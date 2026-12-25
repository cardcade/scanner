import { beforeEach, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { marketPrice, priceUpdate, stockMovement } from "@/db/schema";
import { choose, type Product, readProducts } from "@/games/mtg/prices";
import { syncScryfall } from "@/games/mtg/sync";
import { addLine, commitBatch, createBatch } from "@/inventory/intake";
import { addLocation } from "@/inventory/locations";
import { searchPrintings } from "@/inventory/search";
import { priceFor } from "@/pricing/price";
import { priceStatus, refreshPricesIfOld, updatePrices } from "@/pricing/update";
import { bulkFile, rawCard, testDb } from "./helpers";

let n = 0;
const product = (scryfall_id: string, nm: string, over: object = {}) => ({
  id: ++n, scryfall_id, edition: "Set", variation: "", is_foil: "false",
  condition_values: { nm_price: nm, ex_price: "8.00", vg_price: "6.00", g_price: "4.00" }, ...over,
});
const list = (products: unknown[], date = "2026-12-25") => {
  const file = join(mkdtempSync(join(tmpdir(), "ck-")), "list.json");
  writeFileSync(file, JSON.stringify({ meta: { created_at: `${date} 06:06:44` }, data: products }));
  return file;
};
let db: Db;
beforeEach(async () => {
  db = await testDb();
  await syncScryfall(db, { file: bulkFile([
    rawCard({ id: "a", set: "aaa", collector_number: "1", finishes: ["nonfoil", "foil", "etched"] }),
    rawCard({ id: "b", set: "aaa", collector_number: "2", finishes: ["nonfoil"] })]), log: () => {} });
});
const find = async (q: string) => (await searchPrintings(db, "mtg", q))[0];

test("reads foil, etched and duplicate listings correctly", () => {
  const chosen = new Map();
  [
    product("a", "0.40", { edition: "Mystery Booster/The List" }), product("a", "10.00"),
    product("a", "20.00", { is_foil: "true" }), product("a", "15.00", { is_foil: "true", variation: "Foil Etched Retro Frame" }),
    product("", "1.00"), product("b", "0.00")].forEach((p) => choose(chosen, p));
  const rows = [...chosen.values()].map((c) => c.row);
  expect(rows.map((r) => [r.finish, r.nm])).toEqual([["nonfoil", "10.00"], ["foil", "20.00"], ["etched", "15.00"]]);
  expect(rows[0]).toMatchObject({ lp: "8.00", mp: "6.00", hp: "4.00" });
});

test("reads the list piece by piece, however it is split", async () => {
  const products = [product("a", "1.00", { variation: 'Quote " and } and \\ and é' }), product("b", "2.00")];
  const bytes = new TextEncoder().encode(JSON.stringify({ meta: { created_at: "2026-12-25 06:06:44" }, data: products }));
  for (const size of [1, 7, 100_000]) {
    const seen: Product[] = [];
    const parts = async function* () { for (let i = 0; i < bytes.length; i += size) yield bytes.slice(i, i + size); };
    expect(await readProducts(parts(), (p) => seen.push(p))).toBe("2026-12-25");
    expect(seen as unknown[]).toEqual(products);
  }
  const cut = async function* () { yield bytes.slice(0, -5); };
  await expect(readProducts(cut(), () => {})).rejects.toThrow(/cut off/);
});

test("each update replaces yesterday's prices", async () => {
  await updatePrices(db, "mtg", { file: list([product("a", "10.00"), product("b", "5.00"), product("unknown", "9.00")]) });
  await updatePrices(db, "mtg", { file: list([product("a", "12.00")], "2026-12-26") });
  expect(await db.select().from(marketPrice)).toHaveLength(1);
  const prices = (await find("aaa 1")).finishes[0].prices;
  expect([priceFor(prices, "NM"), priceFor(prices, "LP"), priceFor(prices, "HP"), priceFor(prices, "DMG")]).toEqual([12, 8, 4, null]);
  expect((await find("aaa 2")).finishes[0].prices).toBeNull();
  expect(await priceStatus(db, "mtg")).toBe("Card Kingdom prices from 2026-12-26");
});

test("a broken list keeps the old prices", async () => {
  await updatePrices(db, "mtg", { file: list([product("a", "10.00"), product("b", "5.00")]) });
  await expect(updatePrices(db, "mtg", { file: list([]) })).rejects.toThrow(/keeping the old prices/);
  expect(await db.$count(marketPrice)).toBe(2);
});

test("browsing refreshes old prices once, and waits after a failure", async () => {
  let runs = 0;
  const run = async (d: Db, id: string) => { runs++; await updatePrices(d, id, { file: list([product("a", "10.00")]) }); };
  await Promise.all([refreshPricesIfOld(db, "mtg", run), refreshPricesIfOld(db, "mtg", run), refreshPricesIfOld(db, "mtg", run)]);
  expect(runs).toBe(1);
  const age = (finished: string, started: string) => db.update(priceUpdate)
    .set({ finishedAt: sql`now() - ${finished}::interval`, startedAt: sql`now() - ${started}::interval` }).where(eq(priceUpdate.gameId, "mtg"));
  await age("11 hours", "11 hours");
  expect(await refreshPricesIfOld(db, "mtg", run)).toBe(false);
  await age("13 hours", "13 hours");
  await expect(refreshPricesIfOld(db, "mtg", async () => { throw new Error("offline"); })).rejects.toThrow("offline");
  expect(await refreshPricesIfOld(db, "mtg", run)).toBe(false); // not again straight away
  await age("13 hours", "31 minutes");
  expect(await refreshPricesIfOld(db, "mtg", run)).toBe(true);
});

test("cost is shared out using the price for each card's condition", async () => {
  await updatePrices(db, "mtg", { file: list([product("a", "12.00")]) });
  const batchId = await createBatch(db, "staff", { gameId: "mtg", source: "x" }), locationId = await addLocation(db, "Box");
  const line = { batchId, printingId: (await find("aaa 1")).id, finish: "nonfoil", language: "en", quantity: 1, locationId };
  await addLine(db, "staff", { ...line, condition: "NM" });
  await addLine(db, "staff", { ...line, condition: "DMG" });
  await commitBatch(db, "staff", batchId, 8);
  expect((await db.select().from(stockMovement)).map((m) => Number(m.unitCost)).sort()).toEqual([2, 6]);
});
