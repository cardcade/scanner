import { beforeEach, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { intakeBatch, intakeLine, location, sku, stockLevel, stockMovement } from "@/db/schema";
import { syncScryfall } from "@/games/mtg/sync";
import { addLine, allocateCost, commitBatch, createBatch, type NewLine, removeLine, updateLine } from "@/inventory/intake";
import { listLocations } from "@/inventory/locations";
import { searchPrintings } from "@/inventory/search";
import { bulkFile, rawCard, testDb } from "./helpers";

let db: Db, batchId: number, base: NewLine;
beforeEach(async () => {
  db = await testDb();
  await syncScryfall(db, { file: bulkFile([rawCard({ set: "aaa", collector_number: "1★" })]), log: () => {} });
  const [p] = await searchPrintings(db, "mtg", "aaa 1*");
  batchId = await createBatch(db, "staff", { gameId: "mtg", source: "Walk-in" });
  base = { batchId, printingId: p.id, finish: "nonfoil", condition: "NM", language: "en", quantity: 3 };
});
const failure = async (p: PromiseLike<unknown>) => {
  try { await p; } catch (e) { const err = e as Error; return `${err.message} ${(err.cause as Error)?.message ?? ""}`; }
  throw new Error("expected a failure");
};

test("committing turns lines into stock and merges identical cards", async () => {
  await addLine(db, "staff", base);
  await addLine(db, "staff", { ...base, quantity: 2 });
  await addLine(db, "staff", { ...base, finish: "foil", quantity: 1 });
  expect(await db.$count(stockLevel)).toBe(0); // drafts are not stock
  await commitBatch(db, "staff", batchId, 10);

  expect((await db.select().from(sku)).map((s) => s.code).sort()).toEqual(["MTG-AAA-1★-F-NM-EN", "MTG-AAA-1★-NF-NM-EN"]);
  expect((await db.select().from(stockLevel)).map((s) => s.quantity).sort()).toEqual([1, 5]);
  const [{ paid }] = await db.select({ paid: sql<string>`round(sum(${stockMovement.delta} * ${stockMovement.unitCost}), 2)` }).from(stockMovement);
  expect(paid).toBe("10.00");
});

test("a committed batch is locked", async () => {
  const line = await addLine(db, "staff", base);
  await commitBatch(db, "staff", batchId, null);
  await expect(commitBatch(db, "staff", batchId, null)).rejects.toThrow(/already committed/);
  await expect(addLine(db, "staff", base)).rejects.toThrow(/already committed/);
  await expect(removeLine(db, batchId, line)).rejects.toThrow(/already committed/);
  expect((await db.select().from(stockLevel))[0].quantity).toBe(3);
});

test("an empty batch cannot be committed", async () => {
  await expect(commitBatch(db, "staff", batchId, null)).rejects.toThrow(/at least one/);
  expect((await db.select().from(intakeBatch))[0].status).toBe("draft");
});

test("the database refuses impossible entries", async () => {
  expect(await failure(addLine(db, "staff", { ...base, finish: "etched" }))).toMatch(/foreign key/);
  expect(await failure(addLine(db, "staff", { ...base, quantity: 0 }))).toMatch(/line_quantity/);
  expect(await failure(addLine(db, "staff", { ...base, language: "xx" }))).toMatch(/language/);
  expect(await db.$count(intakeLine)).toBe(0);
});

test("stock never goes negative and always equals its log", async () => {
  await addLine(db, "staff", base);
  await commitBatch(db, "staff", batchId, null);
  const [{ id: skuId }] = await db.select().from(sku);
  const [{ locationId }] = await db.select().from(stockLevel);
  // What the POS does when it processes an order
  const sell = (delta: number) => db.insert(stockMovement).values({ skuId, locationId, delta, reason: "sale", staffId: "staff" });
  await sell(-2);
  expect(await failure(sell(-2))).toMatch(/stock_not_negative/);
  const [{ id: elsewhere }] = await db.insert(location).values({ name: "Case 1" }).returning();
  expect(await failure(db.insert(stockMovement).values({ skuId, locationId: elsewhere, delta: -1, reason: "sale", staffId: "staff" }))).toMatch(/not enough stock/i);
  const [{ total }] = await db.select({ total: sql<number>`sum(${stockMovement.delta})::int` }).from(stockMovement);
  expect((await db.select().from(stockLevel)).map((s) => s.quantity)).toEqual([total]);
  expect(total).toBe(1);
});

test("the stock log cannot be edited or deleted", async () => {
  await addLine(db, "staff", base);
  await commitBatch(db, "staff", batchId, null);
  expect(await failure(db.update(stockMovement).set({ delta: 99 }))).toMatch(/permanent/);
  expect(await failure(db.delete(stockMovement).where(eq(stockMovement.delta, 3)))).toMatch(/permanent/);
});

test("cost is split by market value", () => {
  expect(allocateCost(10, [{ quantity: 1, market: 6 }, { quantity: 2, market: 2 }])).toEqual([6, 2]);
  expect(allocateCost(10, [{ quantity: 4, market: null }])).toEqual([2.5]);
});

test("locations sort naturally", async () => {
  const [{ id: parentId }] = await db.insert(location).values({ name: "Shelf" }).returning();
  await db.insert(location).values(["Box 10", "Box 2", "Box 1"].map((name) => ({ parentId, name })));
  expect((await listLocations(db)).map((l) => l.path)).toEqual(["Shelf", "Shelf > Box 1", "Shelf > Box 2", "Shelf > Box 10"]);
});

test("a scanned line can be corrected until the batch is committed", async () => {
  const line = await addLine(db, "staff", base);
  await updateLine(db, batchId, line, { finish: "foil", condition: "LP", quantity: 4 });
  expect((await db.select().from(intakeLine))[0]).toMatchObject({ finish: "foil", condition: "LP", quantity: 4 });
  expect(await failure(updateLine(db, batchId, line, { finish: "etched" }))).toMatch(/foreign key/);
  await expect(updateLine(db, batchId + 1, line, { quantity: 1 })).rejects.toThrow(/no longer exists/);
  await commitBatch(db, "staff", batchId, null);
  await expect(updateLine(db, batchId, line, { quantity: 1 })).rejects.toThrow(/already committed/);
});
