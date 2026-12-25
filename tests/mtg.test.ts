import { beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { card, externalId, mtgCard, mtgPrinting, printing, printingFinish } from "@/db/schema";
import { syncScryfall } from "@/games/mtg/sync";
import { searchPrintings } from "@/inventory/search";
import { bulkFile, rawCard, testDb } from "./helpers";

const ring = rawCard({ oracle_id: "ring", name: "Sol Ring", set: "frc", collector_number: "21", finishes: ["nonfoil"], released_at: "2026-10-02" });
const cards = [
  ring,
  rawCard({ oracle_id: "ring", name: "Sol Ring", set: "ltc", collector_number: "408", promo_types: ["serialized"] }),
  rawCard({ name: "Teferi, Time Raveler", set: "war", collector_number: "221★", lang: "ja" }),
  rawCard({ name: "Etched One", finishes: ["etched"], tcgplayer_id: undefined, tcgplayer_etched_id: 77 }),
  rawCard({ name: "Lim-Dûl's Vault" }),
  rawCard({ name: "Front // Back", layout: "transform", colors: undefined, image_uris: undefined, card_faces: [
    { name: "Front", colors: ["W"], image_uris: { small: "front.jpg" } }, { name: "Back", colors: ["B"] }] }),
  rawCard({ oracle_id: undefined, name: "Sol Ring // Sol Ring", set: "sld", layout: "reversible_card", card_faces: [
    { oracle_id: "ring", name: "Sol Ring" }, { oracle_id: "ring", name: "Sol Ring" }] }),
  rawCard({ name: "Real Name", flavor_name: "Godzilla, King" }),
  rawCard({ name: "Online Only", games: ["mtgo"] }),
];
let db: Db;
const sync = (list: unknown[]) => syncScryfall(db, { file: bulkFile(list), log: () => {} });
const names = async (q: string) => (await searchPrintings(db, "mtg", q)).map((r) => `${r.name} ${r.set}`);

beforeAll(async () => { db = await testDb(); await sync(cards); });

test("imports paper cards only, sharing one card between printings", async () => {
  expect(await db.$count(printing)).toBe(8);
  expect(await db.$count(card)).toBe(6);
  const [c] = await db.select().from(card).where(eq(card.sourceId, "ring"));
  expect(c.name).toBe("Sol Ring"); // not overwritten by the reversible printing
});

test("keeps Magic details", async () => {
  const [dfc] = await db.select().from(mtgCard).innerJoin(card, eq(card.id, mtgCard.cardId)).where(eq(card.name, "Front // Back"));
  expect(dfc.mtg_card.colors).toEqual(["W", "B"]);
  expect(dfc.mtg_card.faces).toHaveLength(2);
  expect(dfc.mtg_card.legalities).toEqual({ modern: "legal" });
  expect(await db.$count(mtgPrinting, eq(mtgPrinting.serialized, true))).toBe(1);
  const [etched] = await db.select().from(externalId).where(eq(externalId.value, "77"));
  expect(etched.finish).toBe("etched");
});

test("running again changes nothing", async () => {
  const snap = async () => ({ p: await db.select().from(printing), f: await db.$count(printingFinish) });
  const before = await snap();
  await sync(cards);
  expect(await snap()).toEqual(before);
});

test("refuses to retire cards when the file is cut short", async () => {
  await expect(sync(cards.slice(0, 2))).rejects.toThrow(/not retiring/);
  expect(await db.$count(printing, eq(printing.active, true))).toBe(8);
});

test("searches the way staff type", async () => {
  expect(await names("frc 21")).toEqual(["Sol Ring frc"]);
  expect(await names("FRC 021/300")).toEqual(["Sol Ring frc"]);
  expect(await names("war 221*")).toEqual(["Teferi, Time Raveler war"]);
  expect(await names("sol ring")).toHaveLength(3);
  expect(await names("sol ring ltc")).toEqual(["Sol Ring ltc"]);
  expect(await names("lim duls")).toEqual(["Lim-Dûl's Vault tst"]);
  expect(await names("godzilla")).toEqual(["Real Name tst"]);
  expect(await names("%%")).toEqual([]);
});
