import { beforeEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { location, printing, stockLevel } from "@/db/schema";
import { mtgTraits } from "@/games/mtg/shelf";
import { syncScryfall } from "@/games/mtg/sync";
import { putAwayList, setBoxFull } from "@/inventory/boxes";
import { addLine, boxFullAt, commitBatch, createBatch, updateLine } from "@/inventory/intake";
import { listLocations } from "@/inventory/locations";
import { bulkFile, rawCard, testDb } from "./helpers";

const RM = "Magic Rare & Mythic";
const cards = [
  rawCard({ id: "zeal", name: "Zeal", rarity: "rare", colors: ["W"] }),
  rawCard({ id: "angel", name: "Angel", rarity: "mythic", colors: ["W"] }),
  rawCard({ id: "brain", name: "Brain", rarity: "rare", colors: ["U"] }),
  rawCard({ id: "wave", name: "Wave", rarity: "rare", colors: ["U"] }),
  rawCard({ id: "duo", name: "Duo", rarity: "rare", colors: ["W", "U"] }),
  rawCard({ id: "bolt", name: "Bolt", rarity: "common", colors: ["R"] }),
];
let db: Db, batchId: number;
beforeEach(async () => {
  db = await testDb();
  await syncScryfall(db, { file: bulkFile(cards), log: () => {} });
  batchId = await createBatch(db, "staff", { gameId: "mtg", source: "Walk-in" });
});
const idOf = async (sourceId: string) => (await db.select().from(printing).where(eq(printing.sourceId, sourceId)))[0].id;
const add = async (sourceId: string, batch = batchId) =>
  addLine(db, "staff", { batchId: batch, printingId: await idOf(sourceId), finish: "nonfoil", condition: "NM", language: "en", quantity: 1 });
async function sorted(batch = batchId) {
  const path = new Map((await listLocations(db)).map((p) => [p.id, p.path]));
  return (await putAwayList(db, batch)).map((l) => `${l.name}: ${path.get(l.locationId)}`);
}

test("one batch is spread over boxes by rarity, then color, then name", async () => {
  for (const c of ["bolt", "wave", "zeal", "duo", "brain", "angel"]) await add(c);
  expect(await sorted()).toEqual([
    `Angel: ${RM} > Box 1 > White`, `Zeal: ${RM} > Box 1 > White`, `Brain: ${RM} > Box 1 > Blue`, `Wave: ${RM} > Box 1 > Blue`,
    `Duo: ${RM}, other colors > Box 1 > Multicolor`, "Bolt: Magic Common > Box 1 > Red",
  ]);
  await commitBatch(db, "staff", batchId, null);
  expect(new Set((await db.select().from(stockLevel)).map((s) => s.locationId)).size).toBe(4);
});

test("a full box sends that card and the ones after it to a new box", async () => {
  const lines: Record<string, number> = {};
  for (const c of ["bolt", "wave", "zeal", "brain", "angel"]) lines[c] = await add(c);
  await boxFullAt(db, batchId, lines.brain);
  expect(await sorted()).toEqual([
    `Angel: ${RM} > Box 1 > White`, `Zeal: ${RM} > Box 1 > White`, `Brain: ${RM} > Box 2 > Blue`, `Wave: ${RM} > Box 2 > Blue`,
    "Bolt: Magic Common > Box 1 > Red",
  ]);
  // The next batch carries on in the new box
  const next = await createBatch(db, "staff", { gameId: "mtg", source: "Later" });
  await add("angel", next);
  expect(await sorted(next)).toEqual([`Angel: ${RM} > Box 2 > White`]);
  await boxFullAt(db, batchId, lines.wave); // and that one can fill up too
  expect((await sorted())[3]).toBe(`Wave: ${RM} > Box 3 > Blue`);
  await commitBatch(db, "staff", batchId, null);
  await expect(boxFullAt(db, batchId, lines.wave)).rejects.toThrow(/already committed/);
});

test("marking a box full opens the next one once, and it can be undone", async () => {
  await add("angel");
  const boxes = () => db.select().from(location).where(eq(location.boxNumber, 1));
  const [{ id }] = await boxes();
  await setBoxFull(db, id, true);
  await setBoxFull(db, id, true);
  expect((await listLocations(db)).map((p) => p.path)).toEqual([RM, `${RM} > Box 1`, `${RM} > Box 1 > White`, `${RM} > Box 2`]);
  await setBoxFull(db, id, false);
  await add("zeal");
  expect((await sorted())[1]).toBe(`Zeal: ${RM} > Box 1 > White`);
});

test("correcting the version moves the line only when it belongs elsewhere", async () => {
  const line = await add("angel");
  const [{ id }] = await db.select().from(location).where(eq(location.boxNumber, 1));
  await setBoxFull(db, id, true);
  await updateLine(db, batchId, line, { printingId: await idOf("zeal") });
  expect(await sorted()).toEqual([`Zeal: ${RM} > Box 1 > White`]);
  await updateLine(db, batchId, line, { printingId: await idOf("bolt") });
  expect(await sorted()).toEqual(["Bolt: Magic Common > Box 1 > Red"]);
});

test("lines placed by hand before sorted boxes still list, but have no box to fill", async () => {
  const line = await add("angel");
  const [{ id }] = await db.insert(location).values({ name: "Case 1" }).returning();
  await db.execute(`update intake_line set location_id = ${id}`);
  expect(await sorted()).toEqual(["Angel: Case 1"]);
  await expect(boxFullAt(db, batchId, line)).rejects.toThrow(/numbered box/);
});

test("cards without exactly one color", () => {
  const column = (over: object) => mtgTraits({ rarity: "common", colors: [], faces: null, typeLine: "Artifact", set: "tst", setName: "Test Set", ...over }).color.name;
  expect(column({})).toBe("Colorless");
  expect(column({ typeLine: "Basic Land — Forest" })).toBe("Land");
  expect(column({ colors: ["G"], typeLine: "Land Creature — Forest Dryad" })).toBe("Green");
  expect(column({ colors: ["W", "B"], faces: [{ colors: ["W"] }, { colors: ["B"] }] })).toBe("White"); // two-sided: the front counts
  expect(column({ colors: ["U", "R"], faces: [{}, {}] })).toBe("Multicolor"); // split card
});
