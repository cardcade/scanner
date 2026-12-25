import { and, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { card, cardSet, marketPrice, printing, printingFinish } from "@/db/schema";
import { getGame } from "@/games";
import type { Prices } from "@/pricing/price";
import { searchText } from "@/games/text";

export type SearchResult = {
  id: number; name: string; altName: string | null; set: string; setName: string; number: string;
  rarity: string | null; language: string; image: string | null;
  finishes: { code: string; prices: Prices | null }[];
};

const LIMIT = 60;
export const marketPrices = { nm: marketPrice.nm, lp: marketPrice.lp, mp: marketPrice.mp, hp: marketPrice.hp };

/** Accepts "frc 21", "sol ring", or "sol ring frc". */
export async function searchPrintings(db: Db, gameId: string, query: string): Promise<SearchResult[]> {
  const game = getGame(gameId);
  const raw = query.trim().split(/\s+/).filter(Boolean);
  if (query.trim().length < 2) return [];

  if (raw.length === 2) {
    const [set, number] = raw;
    const exact = await run(db, gameId, and(
      eq(cardSet.code, set.toLowerCase()),
      sql`lower(${printing.collectorNumber}) = ${game.normalizeCollectorNumber(number).toLowerCase()}`,
    )!, "");
    if (exact.length) return exact;
  }

  const words = searchText(query).split(" ").filter(Boolean);
  if (!words.length) return [];
  const named = (list: string[]) => {
    const all = (col: SQL) => and(...list.map((w) => sql`${col} like ${`%${w}%`}`));
    return or(all(sql`${card.searchName}`), all(sql`${printing.searchAltName}`))!;
  };
  const last = raw.at(-1)!.toLowerCase();
  const [setMatch] = words.length > 1
    ? await db.select({ id: cardSet.id }).from(cardSet).where(and(eq(cardSet.gameId, gameId), eq(cardSet.code, last))) : [];
  if (setMatch) {
    const inSet = await run(db, gameId, and(eq(printing.setId, setMatch.id), named(words.slice(0, -1)))!, words.slice(0, -1).join(" "));
    if (inSet.length) return inSet;
  }
  return run(db, gameId, named(words), words.join(" "));
}

async function run(db: Db, gameId: string, where: SQL, name: string): Promise<SearchResult[]> {
  const rows = await db.select({
    id: printing.id, name: card.name, altName: printing.altName, set: cardSet.code, setName: cardSet.name,
    number: printing.collectorNumber, rarity: printing.rarity, language: printing.defaultLanguage, image: printing.imageSmall,
  }).from(printing)
    .innerJoin(card, eq(card.id, printing.cardId))
    .innerJoin(cardSet, eq(cardSet.id, printing.setId))
    .where(and(eq(printing.gameId, gameId), eq(printing.active, true), where))
    .orderBy(
      sql`case when ${card.searchName} in (${name}, ${`the ${name}`}) or ${printing.searchAltName} = ${name} then 0
               when ${card.searchName} like ${`${name}%`} then 1 else 2 end`,
      // Real cards before art cards and tokens that share the name
      sql`${cardSet.setType} in ('memorabilia','token')`,
      desc(printing.releasedAt), card.name, printing.id,
    ).limit(LIMIT);
  if (!rows.length) return [];

  const order = getGame(gameId).finishes.map((f) => f.code);
  const finishes = await db.select({ id: printingFinish.printingId, code: printingFinish.finish, prices: marketPrices })
    .from(printingFinish)
    .leftJoin(marketPrice, and(eq(marketPrice.printingId, printingFinish.printingId), eq(marketPrice.finish, printingFinish.finish)))
    .where(inArray(printingFinish.printingId, rows.map((r) => r.id)));
  return rows.map((r) => ({
    ...r,
    finishes: finishes.filter((f) => f.id === r.id).map(({ code, prices }) => ({ code, prices }))
      .sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code)),
  }));
}

/** Every printing that shares a picture, newest first. The scanner cannot tell these apart by itself. */
export function printingsForLook(db: Db, gameId: string, lookId: number) {
  return run(db, gameId, eq(printing.lookId, lookId), "");
}
