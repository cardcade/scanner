import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import type { PriceList, PriceRow } from "../types";

export type Product = {
  id: number; scryfall_id: string | null; edition: string; variation: string; is_foil: string;
  condition_values: { nm_price: string; ex_price: string; vg_price: string; g_price: string };
};
const positive = (v: string) => (Number(v) > 0 ? v : null);

/** Card Kingdom only offers its whole price list, renewed daily; there is no lookup for a single card. */
export async function cardKingdomPrices(file?: string): Promise<PriceList> {
  let bytes: AsyncIterable<Uint8Array>;
  if (file) bytes = file.endsWith(".gz") ? createReadStream(file).pipe(createGunzip()) : createReadStream(file);
  else {
    const res = await fetch("https://api.cardkingdom.com/api/v2/pricelist", {
      headers: { "User-Agent": "CardDatabase/0.1" }, signal: AbortSignal.timeout(20 * 60_000), cache: "no-store" });
    if (!res.ok || !res.body) throw new Error(`Card Kingdom price list failed: HTTP ${res.status}`);
    bytes = Readable.fromWeb(res.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
  }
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
  const nm = positive(p.condition_values.nm_price);
  if (!p.scryfall_id || !nm) return;
  const finish = p.is_foil !== "true" ? "nonfoil" : /etched/i.test(p.variation) ? "etched" : "foil";
  // Card Kingdom grades: EX, VG and G are our LP, MP and HP.
  const { ex_price, vg_price, g_price } = p.condition_values;
  const row = { sourceId: p.scryfall_id, finish, nm, lp: positive(ex_price), mp: positive(vg_price), hp: positive(g_price) };
  // A few List reprints are filed under the original card's ID; the original wins.
  const next = { row, reprint: p.edition.startsWith("Mystery Booster"), id: p.id };
  const key = `${row.sourceId}|${finish}`, now = chosen.get(key);
  if (!now || Number(next.reprint) < Number(now.reprint) || (next.reprint === now.reprint && next.id < now.id)) chosen.set(key, next);
}
