import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { text as readText } from "node:stream/consumers";
import { createGunzip } from "node:zlib";
import type { PriceList, PriceRow } from "../types";

export type Product = {
  id: number; scryfall_id: string | null; edition: string; variation: string; is_foil: string;
  /** The buylist: what Card Kingdom pays, and how many it still wants. It lists a price even when it wants none. */
  price_buy: string; qty_buying: number;
  condition_values: { nm_price: string };
};

const get = async (url: string) => {
  const res = await fetch(url, { headers: { "User-Agent": "CardDatabase/0.1" }, signal: AbortSignal.timeout(20 * 60_000), cache: "no-store" });
  if (!res.ok || !res.body) throw new Error(`${new URL(url).hostname} refused the price list: HTTP ${res.status}`);
  return Readable.fromWeb(res.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
};
const MTGJSON = "https://mtgjson.com/api/v5";

/**
 * Card Kingdom's daily Near Mint prices, as republished by MTGJSON (free, MIT licence). Card Kingdom itself refuses
 * requests from Vercel, so the online app uses this. A few percent of Card Kingdom's prices are missing here.
 */
export async function mtgjsonPrices(open = (file: string) => get(`${MTGJSON}/${file}`)): Promise<PriceList> {
  const ids = async (file: string) => readIds((await open(file)).pipe(createGunzip()));
  const [prices, cards, tokens] = await Promise.all([
    open("AllPricesToday.json.gz").then(async (s) => JSON.parse(await readText(s.pipe(createGunzip())))),
    ids("csv/cardIdentifiers.csv.gz"), ids("csv/tokenIdentifiers.csv.gz"),
  ]);
  return { listDate: prices.meta.date, rows: mtgjsonRows(prices.data, new Map([...cards, ...tokens])), partial: true };
}

type Daily = Record<string, number>;
type ByFinish = { normal?: Daily; foil?: Daily; etched?: Daily };
type MtgjsonPrices = Record<string, { paper?: { cardkingdom?: { retail?: ByFinish; buylist?: ByFinish } } }>;

const latest = (days?: Daily) => {
  const price = Object.entries(days ?? {}).sort().at(-1)?.[1];
  return price && price > 0 ? price.toFixed(2) : null;
};

export function mtgjsonRows(data: MtgjsonPrices, ids: Map<string, string>): PriceRow[] {
  const rows = new Map<string, PriceRow>();
  for (const [uuid, { paper }] of Object.entries(data)) {
    const sourceId = ids.get(uuid), store = paper?.cardkingdom;
    if (!sourceId || !store) continue;
    for (const [name, finish] of [["normal", "nonfoil"], ["foil", "foil"], ["etched", "etched"]] as const) {
      const price = latest(store.retail?.[name]), buyPrice = latest(store.buylist?.[name]);
      // Both faces of a double-faced card share one Scryfall ID; the first is enough.
      if ((price || buyPrice) && !rows.has(`${sourceId}|${finish}`))
        rows.set(`${sourceId}|${finish}`, { sourceId, finish, price, buyPrice });
    }
  }
  return [...rows.values()];
}

/** MTGJSON's own card IDs, matched to Scryfall's. The two ID columns hold plain text and are found by name. */
async function readIds(lines: Readable) {
  const ids = new Map<string, string>();
  let uuid = -1, scryfallId = -1;
  for await (const line of createInterface({ input: lines, crlfDelay: Infinity })) {
    const cells = line.split(",");
    if (uuid < 0) {
      uuid = cells.indexOf("uuid");
      scryfallId = cells.indexOf("scryfallId");
      if (uuid < 0 || scryfallId < 0) throw new Error("MTGJSON's ID list has changed format.");
    } else if (cells[scryfallId]) ids.set(cells[uuid], cells[scryfallId]);
  }
  return ids;
}

/** Card Kingdom's own complete list. Works from the shop's computer, not from Vercel. */
export async function cardKingdomPrices(file?: string): Promise<PriceList> {
  let bytes: AsyncIterable<Uint8Array>;
  if (file) bytes = file.endsWith(".gz") ? createReadStream(file).pipe(createGunzip()) : createReadStream(file);
  else bytes = await get("https://api.cardkingdom.com/api/v2/pricelist");
  const chosen = new Map<string, Choice>();
  const listDate = await readProducts(bytes, (p) => choose(chosen, p));
  return { listDate, rows: [...chosen.values()].map((c) => c.row) };
}

/**
 * Reads {"meta":{...},"data":[{...},{...}]} one product at a time. Unpacked, the list is about 70 MB, too much to hold
 * at once on a small server.
 */
export async function readProducts(bytes: AsyncIterable<Uint8Array>, each: (p: Product) => void): Promise<string> {
  const decoder = new TextDecoder();
  let text = "", at = 0, start = -1, depth = 0, quoted = false, listDate = "", ended = false;
  for await (const chunk of bytes) {
    text += decoder.decode(chunk, { stream: true });
    for (; at < text.length; at++) {
      const c = text.charCodeAt(at);
      if (quoted) {
        if (c === 92) at++; // backslash: skip the escaped character
        else if (c === 34) quoted = false;
      } else if (c === 34) quoted = true;
      else if (c === 123 && ++depth === 2) start = at;
      else if (c === 125 && --depth === 1) {
        const value = JSON.parse(text.slice(start, at + 1));
        if (listDate) each(value);
        else listDate = String(value.created_at).slice(0, 10); // "meta" comes first
        start = -1;
      } else if (c === 125 && depth === 0) ended = true;
    }
    const keep = start < 0 ? text.length : start;
    text = text.slice(keep);
    at -= keep;
    if (start >= 0) start = 0;
  }
  if (!ended || !/^\d{4}-\d\d-\d\d$/.test(listDate)) throw new Error("The price list was cut off or has changed format.");
  return listDate;
}

type Choice = { row: PriceRow; reprint: boolean; id: number };

/** Keeps one listing per printing and finish. */
export function choose(chosen: Map<string, Choice>, p: Product) {
  const price = Number(p.condition_values.nm_price) > 0 ? p.condition_values.nm_price : null;
  const buyPrice = p.qty_buying > 0 && Number(p.price_buy) > 0 ? p.price_buy : null;
  if (!p.scryfall_id || !(price || buyPrice)) return;
  const finish = p.is_foil !== "true" ? "nonfoil" : /etched/i.test(p.variation) ? "etched" : "foil";
  const row = { sourceId: p.scryfall_id, finish, price, buyPrice };
  // A few List reprints are filed under the original card's ID; the original wins.
  const next = { row, reprint: p.edition.startsWith("Mystery Booster"), id: p.id };
  const key = `${row.sourceId}|${finish}`, now = chosen.get(key);
  if (!now || Number(next.reprint) < Number(now.reprint) || (next.reprint === now.reprint && next.id < now.id)) chosen.set(key, next);
}
