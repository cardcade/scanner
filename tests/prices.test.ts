import { beforeEach, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { marketPrice, priceUpdate, stockMovement } from "@/db/schema";
import { choose, mtgjsonPrices, mtgjsonRows, type Product, readProducts } from "@/games/mtg/prices";
import { getGame } from "@/games";
import { syncScryfall } from "@/games/mtg/sync";
import { addLine, commitBatch, createBatch } from "@/inventory/intake";
import { searchPrintings } from "@/inventory/search";
import { priceStatus, refreshPricesIfOld, updatePrices } from "@/pricing/update";
import { bulkFile, rawCard, testDb } from "./helpers";

let n = 0;
const product = (scryfall_id: string, nm: string, over: object = {}) => ({
  id: ++n, scryfall_id, edition: "Set", variation: "", is_foil: "false", price_buy: "0.00", qty_buying: 0,
  condition_values: { nm_price: nm }, ...over,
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
  expect(rows.map((r) => [r.finish, r.price])).toEqual([["nonfoil", "10.00"], ["foil", "20.00"], ["etched", "15.00"]]);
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
  expect((await find("aaa 1")).finishes[0].price).toBe("12.00");
  expect((await find("aaa 2")).finishes[0].price).toBeNull();
  expect(await priceStatus(db, "mtg")).toBe("Card Kingdom prices from 2026-12-26");
});

test("the daily source updates prices and keeps those it leaves out", async () => {
  await updatePrices(db, "mtg", { file: list([product("a", "10.00"), product("b", "5.00")]) });
  const day = (price: number) => ({ "2026-12-25": 1, "2026-12-26": price });
  const files: Record<string, string> = {
    "AllPricesToday.json.gz": JSON.stringify({ meta: { date: "2026-12-26" }, data: {
      u1: { paper: { cardkingdom: { retail: { normal: day(11), etched: day(30) } } } },
      back: { paper: { cardkingdom: { retail: { normal: day(99) } } } },
      token: { paper: { cardkingdom: { retail: { foil: day(20) } } } },
      u2: { paper: { tcgplayer: { retail: { normal: day(7) } } } }, u3: { mtgo: {} } } }),
    "csv/cardIdentifiers.csv.gz": 'uuid,scryfallId,other\nu1,a,"x,y"\nback,a,\nu2,b,\nu3,,\n',
    "csv/tokenIdentifiers.csv.gz": "scryfallId,uuid\na,token\n",
  };
  const load = () => mtgjsonPrices(async (name) => Readable.from([gzipSync(files[name])]));
  const { prices } = getGame("mtg"), real = prices!.load;
  prices!.load = load;
  try { await updatePrices(db, "mtg"); } finally { prices!.load = real; }
  const rows = await db.select().from(marketPrice).orderBy(marketPrice.price);
  expect(rows.map((r) => [r.finish, r.price])).toEqual([["nonfoil", "5.00"], ["nonfoil", "11.00"], ["foil", "20.00"], ["etched", "30.00"]]);
  expect(await priceStatus(db, "mtg")).toBe("Card Kingdom prices from 2026-12-26");
  files["csv/cardIdentifiers.csv.gz"] = "changed\n";
  await expect(load()).rejects.toThrow(/changed format/);
});

const buying = (price_buy: string, qty_buying = 5) => ({ price_buy, qty_buying });

test("the buylist price is kept apart, and only while the store is buying", async () => {
  await updatePrices(db, "mtg", { file: list([product("a", "10.00", buying("6.00")), product("b", "5.00", buying("2.00", 0))]) });
  expect((await find("aaa 1")).finishes[0]).toMatchObject({ price: "10.00", buyPrice: "6.00" });
  expect((await find("aaa 2")).finishes[0]).toMatchObject({ price: "5.00", buyPrice: null });
  // Bought but not sold today
  await updatePrices(db, "mtg", { file: list([product("a", "0.00", buying("7.00")), product("b", "5.00")]) });
  expect((await find("aaa 1")).finishes[0]).toMatchObject({ price: null, buyPrice: "7.00" });
});

test("a partial list keeps old sell prices but never old buylist prices", async () => {
  await updatePrices(db, "mtg", { file: list([product("a", "10.00", buying("6.00")), product("a", "20.00", { is_foil: "true", ...buying("9.00") }), product("b", "5.00", buying("2.00"))]) });
  const store = (retail: object, buylist: object) => ({ paper: { cardkingdom: { retail, buylist } } });
  const rows = mtgjsonRows({ u1: store({ normal: { "2026-12-25": 1, "2026-12-26": 11 } }, { foil: { "2026-12-26": 9.5 } }), u2: store({ normal: { "2026-12-26": 6 } }, { normal: { "2026-12-26": 3 } }) },
    new Map([["u1", "a"]]));
  expect(rows).toEqual([{ sourceId: "a", finish: "nonfoil", price: "11.00", buyPrice: null }, { sourceId: "a", finish: "foil", price: null, buyPrice: "9.50" }]);
  const { prices } = getGame("mtg"), real = prices!.load;
  prices!.load = async () => ({ listDate: "2026-12-26", partial: true, rows: [...rows, { sourceId: "a", finish: "etched", price: "30.00", buyPrice: "12.00" }] });
  try { await updatePrices(db, "mtg"); } finally { prices!.load = real; }
  expect((await find("aaa 1")).finishes.map((f) => [f.code, f.price, f.buyPrice])).toEqual([["nonfoil", "11.00", null], ["foil", "20.00", "9.50"], ["etched", "30.00", "12.00"]]);
  expect((await find("aaa 2")).finishes[0]).toMatchObject({ price: "5.00", buyPrice: null });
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

test("cost is shared out by Near Mint price, whatever the condition", async () => {
  await updatePrices(db, "mtg", { file: list([product("a", "12.00")]) });
  const batchId = await createBatch(db, "staff", { gameId: "mtg", source: "x" });
  const line = { batchId, printingId: (await find("aaa 1")).id, finish: "nonfoil", language: "en", quantity: 1 };
  await addLine(db, "staff", { ...line, condition: "NM" });
  await addLine(db, "staff", { ...line, condition: "DMG" });
  await commitBatch(db, "staff", batchId, 8);
  expect((await db.select().from(stockMovement)).map((m) => Number(m.unitCost))).toEqual([4, 4]);
});
