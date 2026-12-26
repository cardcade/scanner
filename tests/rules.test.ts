import { beforeEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { intakeBatch, location, printing, stockLevel, stockMovement } from "@/db/schema";
import { syncScryfall } from "@/games/mtg/sync";
import { putAwayList, renameBox, setBoxFull, setRule } from "@/inventory/boxes";
import { addLine, boxFullAt, commitBatch, createBatch, deleteBatch } from "@/inventory/intake";
import { listLocations } from "@/inventory/locations";
import { addOwner, listOwners, renameOwner } from "@/inventory/owners";
import type { Rule } from "@/inventory/rules";
import { bulkFile, rawCard, testDb } from "./helpers";

const cards = [
  rawCard({ id: "angel", name: "Angel", rarity: "mythic", colors: ["W"] }),
  rawCard({ id: "brain", name: "Brain", rarity: "rare", colors: ["U"] }),
  rawCard({ id: "drop", name: "Drop", rarity: "common", colors: ["U"] }),
  rawCard({ id: "duo", name: "Duo", rarity: "rare", colors: ["W", "U"] }),
];
const colorFirst: Rule = { keys: ["color", "rarity"], container: "Box", separate: true };
let db: Db;
beforeEach(async () => {
  db = await testDb();
  await syncScryfall(db, { file: bulkFile(cards), log: () => {} });
});
const batch = (ownerId: number | null = null) => createBatch(db, "staff", { gameId: "mtg", source: "Pile", ownerId });
async function add(batchId: number, ...names: string[]) {
  const ids: number[] = [];
  for (const n of names) {
    const [{ id }] = await db.select().from(printing).where(eq(printing.sourceId, n));
    ids.push(await addLine(db, "staff", { batchId, printingId: id, finish: "nonfoil", condition: "NM", language: "en", quantity: 2 }));
  }
  return ids;
}
async function sorted(batchId: number) {
  const path = new Map((await listLocations(db)).map((p) => [p.id, p.path]));
  return (await putAwayList(db, batchId)).map((l) => `${l.name}: ${path.get(l.locationId)}`);
}
const inStock = async () => (await db.select().from(stockLevel)).reduce((s, l) => s + l.quantity, 0);

test("color first, then rarity; drafts move, stock stays", async () => {
  const [old, draft] = [await batch(), await batch()];
  await add(old, "drop", "angel");
  await commitBatch(db, "staff", old, null);
  const before = await sorted(old);
  await add(draft, "duo", "drop", "brain", "angel");
  await setRule(db, "mtg", null, colorFirst);
  expect(await sorted(draft)).toEqual([
    "Angel: Magic White > Box 1 > Rare & Mythic", "Brain: Magic Blue > Box 1 > Rare & Mythic", "Drop: Magic Blue > Box 1 > Common",
    "Duo: Magic Multicolor > Box 1 > Rare & Mythic",
  ]);
  expect((await sorted(old)).sort()).toEqual(before.sort());
  await setRule(db, "mtg", null, null);
  expect((await sorted(draft))[0]).toBe("Angel: Magic Rare & Mythic > Box 1 > White");
});

test("a rule with other columns starts a new box instead of mixing", async () => {
  const [a, b] = [await batch(), await batch()];
  await add(a, "angel");
  await commitBatch(db, "staff", a, null);
  await setRule(db, "mtg", null, { ...colorFirst, keys: ["rarity", "set"] });
  await add(b, "angel");
  expect(await sorted(b)).toEqual(["Angel: Magic Rare & Mythic > Box 2 > Test Set (TST)"]);
  await setRule(db, "mtg", null, { ...colorFirst, keys: ["rarity", "set"], container: "Binder" });
  expect(await sorted(b)).toEqual(["Angel: Magic Rare & Mythic > Binder 1 > Test Set (TST)"]);
});

test("bad rules are refused", async () => {
  for (const keys of [["color"], ["color", "color"], ["color", "smell"]])
    await expect(setRule(db, "mtg", null, { ...colorFirst, keys })).rejects.toThrow(/Choose/);
});

test("owners never share storage, and each can have a rule", async () => {
  const [ana, ben] = [await addOwner(db, "Ana"), await addOwner(db, "Ben")];
  const [shop, a, b] = [await batch(), await batch(ana), await batch(ben)];
  for (const x of [shop, a, b]) await add(x, "drop", "brain");
  expect(await sorted(a)).toEqual([
    "Brain: Ana (consignment) > Magic > Folder 1 > Rare & Mythic, Blue", "Drop: Ana (consignment) > Magic > Folder 1 > Common, Blue",
  ]);
  // Ana's full folder does not touch Ben's
  await boxFullAt(db, a, (await putAwayList(db, a))[1].id);
  expect((await sorted(a))[1]).toBe("Drop: Ana (consignment) > Magic > Folder 2 > Common, Blue");
  await setRule(db, "mtg", ben, colorFirst);
  expect(await sorted(b)).toEqual([
    "Brain: Ben (consignment) > Magic Blue > Box 1 > Rare & Mythic", "Drop: Ben (consignment) > Magic Blue > Box 1 > Common",
  ]);
  // The shop's order carries over to Ana, who has no rule, but not to Ben
  await setRule(db, "mtg", null, { ...colorFirst, keys: ["color", "rarity", "set"] });
  expect((await sorted(a))[0]).toContain("> Blue, Rare & Mythic");
  await setRule(db, "mtg", null, null);
  const owns = async (id: number) => new Set((await putAwayList(db, id)).map((l) => l.locationId));
  const all = [await owns(shop), await owns(a), await owns(b)];
  expect(new Set(all.flatMap((s) => [...s])).size).toBe(all.reduce((n, s) => n + s.size, 0));

  await commitBatch(db, "staff", a, null);
  expect((await listOwners(db)).map((o) => [o.name, o.cards])).toEqual([["Ana", 4], ["Ben", 0]]);
  await expect(commitBatch(db, "staff", b, 5)).rejects.toThrow(/no cost/);
});

test("a full folder's successor belongs to the same owner", async () => {
  const ana = await addOwner(db, "Ana");
  await add(await batch(ana), "brain");
  const [box] = await db.select().from(location).where(eq(location.boxNumber, 1));
  await setBoxFull(db, box.id, true);
  const [next] = await db.select().from(location).where(eq(location.boxNumber, 2));
  expect(next).toMatchObject({ name: "Folder 2", ownerId: ana, sortedBy: "rarity,color" });
});

test("a renamed folder keeps its cards and its place in the numbering", async () => {
  const ana = await addOwner(db, "Ana");
  const a = await batch(ana);
  const [line] = await add(a, "brain");
  const [box] = await db.select().from(location).where(eq(location.boxNumber, 1));
  await renameBox(db, box.id, "Trade binder");
  await add(a, "drop");
  expect(await sorted(a)).toEqual([
    "Brain: Ana (consignment) > Magic > Trade binder > Rare & Mythic, Blue", "Drop: Ana (consignment) > Magic > Trade binder > Common, Blue",
  ]);
  await boxFullAt(db, a, line);
  expect((await sorted(a))[0]).toContain("> Folder 2 >");
  const [second] = await db.select().from(location).where(eq(location.boxNumber, 2));
  await expect(renameBox(db, second.id, "trade BINDER")).rejects.toThrow(/already/);
  await expect(renameBox(db, second.id, "Folder 1")).rejects.toThrow(/uses itself/);
  await renameBox(db, box.id, "");
  expect((await listLocations(db)).find((l) => l.id === box.id)!.path).toBe("Ana (consignment) > Magic > Folder 1");
});

test("renaming an owner renames their storage; names are unique", async () => {
  const ana = await addOwner(db, "Ana");
  await addOwner(db, "Ben");
  const a = await batch(ana);
  await add(a, "brain");
  await renameOwner(db, ana, "Anna");
  await add(a, "drop");
  expect((await sorted(a)).every((l) => l.includes(": Anna (consignment) > Magic > Folder 1"))).toBe(true);
  await expect(renameOwner(db, ana, "ben")).rejects.toThrow(/already/);
  await expect(addOwner(db, "BEN")).rejects.toThrow(/already/);
});

test("deleting a draft hides it and locks it", async () => {
  const a = await batch();
  await add(a, "brain");
  await deleteBatch(db, "staff", a);
  expect((await db.select().from(intakeBatch))[0]).toMatchObject({ status: "deleted", deletedBy: "staff" });
  await expect(add(a, "drop")).rejects.toThrow(/deleted/);
  await expect(commitBatch(db, "staff", a, null)).rejects.toThrow(/deleted/);
  await expect(deleteBatch(db, "staff", a)).rejects.toThrow(/already deleted/);
});

test("deleting a batch in stock takes out only its cards and its cost", async () => {
  const [a, b] = [await batch(), await batch()];
  for (const x of [a, b]) { await add(x, "brain", "brain"); await commitBatch(db, "staff", x, 8); }
  await deleteBatch(db, "staff", a);
  expect(await inStock()).toBe(4);
  const cost = (await db.select().from(stockMovement)).reduce((s, m) => s + m.delta * Number(m.unitCost), 0);
  expect(cost).toBeCloseTo(8);
});

test("a batch whose cards were sold can't be deleted, and nothing changes", async () => {
  const a = await batch();
  await add(a, "angel", "brain");
  await commitBatch(db, "staff", a, null);
  const [last] = (await db.select().from(stockLevel)).slice(-1);
  await db.insert(stockMovement).values({ skuId: last.skuId, locationId: last.locationId, delta: -1, reason: "sale", staffId: "staff" });
  await expect(deleteBatch(db, "staff", a)).rejects.toThrow(/already left stock/);
  expect(await inStock()).toBe(3);
  expect((await db.select().from(intakeBatch))[0].status).toBe("committed");
});
