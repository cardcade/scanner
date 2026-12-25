import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { look, printing } from "@/db/schema";
import { syncScryfall } from "@/games/mtg/sync";
import { printingsForLook, type SearchResult } from "@/inventory/search";
import { CARD_RATIO, findCards, GUIDE_HEIGHT } from "@/scan/detect";
import { fullImage, hash } from "@/scan/hash";
import { buildScanIndex } from "@/scan/index-builder";
import { loadScanIndex, scanIndexVersion } from "@/scan/load-index";
import { findMatch, type Match, RECORD_WORDS } from "@/scan/match";
import { Tracker } from "@/scan/tracker";
import { chooseVersion } from "@/scan/versions";
import { bulkFile, rawCard, testDb } from "./helpers";

/** A made-up card picture: dark border around blocks that differ per seed. */
function picture(seed: number, width = 146, height = 204) {
  let s = seed * 7919 + 1;
  const blocks = Array.from({ length: 80 }, () => ((s = (s * 48271) % 2147483647) % 220) + 20);
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const edge = x < 5 || y < 5 || x >= width - 5 || y >= height - 5;
    data[y * width + x] = edge ? 15 : blocks[((y * 10) / height | 0) * 8 + ((x * 8) / width | 0)];
  }
  return { data, width, height };
}
const png = (seed: number) => {
  const p = picture(seed);
  return sharp(Buffer.from(p.data), { raw: { width: p.width, height: p.height, channels: 1 } }).png().toBuffer();
};
const index = (seeds: number[]) => {
  const out = new Uint32Array(seeds.length * RECORD_WORDS);
  seeds.forEach((s, i) => { const p = picture(s); out.set([s, 100 + s, ...hash(p, fullImage(p))], i * RECORD_WORDS); });
  return out;
};
/** Card lying crooked and off-centre on a bright table, darker than the original. */
function photo(seed: number) {
  const gw = GUIDE_HEIGHT * CARD_RATIO, width = Math.round(gw * 1.5), height = Math.round(GUIDE_HEIGHT * 1.35), card = picture(seed);
  const data = new Uint8Array(width * height).fill(190), a = 0.05;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dx = x - width / 2 - 6, dy = y - height / 2 + 5;
    const u = (dx * Math.cos(a) + dy * Math.sin(a)) / gw + 0.5, v = (dy * Math.cos(a) - dx * Math.sin(a)) / GUIDE_HEIGHT + 0.5;
    if (u >= 0 && v >= 0 && u < 1 && v < 1) data[y * width + x] = card.data[(v * 204 | 0) * 146 + (u * 146 | 0)] * 0.7;
  }
  return { img: { data, width, height }, guide: { x: (width - gw) / 2, y: (height - GUIDE_HEIGHT) / 2, width: gw, height: GUIDE_HEIGHT } };
}
const recognise = (seed: number, idx: Uint32Array) => {
  const { img, guide } = photo(seed);
  return findMatch(idx, findCards(img, guide).map((q) => hash(img, q)));
};

test("finds a crooked card and names the right one", () => {
  const idx = index([1, 2, 3, 4, 5, 6, 7, 8]);
  for (const seed of [2, 5, 8]) expect(recognise(seed, idx)).toMatchObject({ look: seed, card: 100 + seed });
});

test("a card that is not in the index is not accepted", () => {
  const tracker = new Tracker(), m = recognise(50, index([1, 2, 3, 4]));
  for (let t = 0; t < 1000; t += 100) expect(tracker.next(m, t)).toBeNull();
});

const good = (card: number): Match => ({ look: card, card, distance: 80, margin: 120 });
const weak = (card: number): Match => ({ look: card, card, distance: 155, margin: 45 });

test("holding a card adds it once; lifting it and laying it down again adds another", () => {
  const t = new Tracker();
  expect(t.next(good(1), 0)).toBeTruthy();
  expect(t.next(good(1), 100)).toBeNull();
  expect(t.next(null, 200)).toBeNull(); // a blurry moment is not a new card
  expect(t.next(good(1), 900)).toBeNull();
  t.next(null, 1500); t.next(null, 2300);
  expect(t.next(good(1), 2400)).toBeTruthy();
});
test("a new card on top is added right away, weak matches need two looks", () => {
  const t = new Tracker();
  t.next(good(1), 0);
  expect(t.next(good(2), 100)).toBeTruthy();
  expect(t.next(weak(3), 200)).toBeNull();
  expect(t.next(weak(4), 300)).toBeNull();
  expect(t.next(weak(4), 400)).toBeTruthy();
});

test("chooses a version by set, then finish, then newest", () => {
  const v = (id: number, set: string, ...codes: string[]) => ({ id, set, finishes: codes.map((code) => ({ code, prices: null })) }) as SearchResult;
  const all = [v(1, "new", "nonfoil"), v(2, "mid", "nonfoil", "foil"), v(3, "old", "foil")];
  expect(chooseVersion(all, [], "nonfoil")).toMatchObject({ card: { id: 1 }, unsure: true });
  expect(chooseVersion(all, [], "foil")).toMatchObject({ card: { id: 2 }, unsure: true });
  expect(chooseVersion(all, ["old"], "foil")).toMatchObject({ card: { id: 3 }, unsure: false });
  expect(chooseVersion(all, ["old"], "nonfoil")).toMatchObject({ card: { id: 3 }, finish: "foil" });
  expect(chooseVersion(all, ["xyz"], "foil")).toBeNull();
});

test("builds the index, shares pictures between reprints, and redoes only what changed", async () => {
  const db = await testDb();
  const art = (url: string) => ({ illustration_id: "art-1", oracle_id: "o1", name: "Reprinted", image_uris: { thumb: url } });
  const cards = [rawCard({ ...art("1"), set: "aaa" }), rawCard({ ...art("2"), set: "bbb" }), rawCard({ illustration_id: "art-2", image_uris: { thumb: "3" } }),
    rawCard({ illustration_id: "art-3", image_status: "placeholder" })];
  const sync = (list: unknown[]) => syncScryfall(db, { file: bulkFile(list), log: () => {} });
  const fetched: string[] = [];
  const build = () => buildScanIndex(db, "mtg", { log: () => {}, getPicture: async (url) => { fetched.push(url); return png(Number(url)); } });
  await sync(cards);
  await build();
  expect(fetched.sort()).toEqual(["1", "3"]);
  const version = await scanIndexVersion(db, "mtg"), data = await loadScanIndex(db, "mtg", version);
  expect(data.byteLength).toBe(2 * RECORD_WORDS * 4);

  const m = recognise(1, new Uint32Array(data.buffer))!;
  expect((await printingsForLook(db, "mtg", m.look)).map((p) => p.set).sort()).toEqual(["aaa", "bbb"]);

  await sync(cards); await build();
  expect(fetched).toHaveLength(2);
  await sync([cards[0], cards[1], { ...cards[2], image_uris: { thumb: "4" } }, cards[3]]); await build();
  expect(fetched.at(-1)).toBe("4");
  expect(await scanIndexVersion(db, "mtg")).not.toBe(version);
});

test("updating one new set adds it and leaves everything else alone", async () => {
  const db = await testDb(), old = Array.from({ length: 5 }, () => rawCard());
  await syncScryfall(db, { file: bulkFile(old), log: () => {} });
  const real = globalThis.fetch, asked: string[] = [];
  const pages = [{ data: [rawCard({ set: "new" })], has_more: true, next_page: "https://api.scryfall.com/page2" }, { data: [rawCard({ set: "new" })], has_more: false }];
  globalThis.fetch = (async (url: string) => { asked.push(url); return Response.json(pages[asked.length - 1]); }) as unknown as typeof fetch;
  try { await syncScryfall(db, { sets: ["new"], log: () => {} }); } finally { globalThis.fetch = real; }
  expect(asked[0]).toContain("e%3Anew");
  expect(await db.$count(printing, eq(printing.active, true))).toBe(7);
  expect(await db.$count(look)).toBe(7);
});
