import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { cardSet, look, printing } from "@/db/schema";
import { getGame } from "@/games";
import { priceStatus, updatePrices } from "@/pricing/update";
import { buildScanIndex } from "@/scan/index-builder";

/** Vercel stops a request after 300 seconds; leave time to finish the step in progress. */
export const TIME_LIMIT_MS = 240_000;

export async function updateStatus(db: Db, gameId: string) {
  const [cards, [newest], prices, [scan]] = await Promise.all([
    db.$count(printing, eq(printing.gameId, gameId)),
    db.select({ name: cardSet.name }).from(cardSet)
      .where(and(eq(cardSet.gameId, gameId), sql`${cardSet.releasedAt} <= current_date`, sql`${cardSet.setType} in ('expansion','core','commander')`))
      .orderBy(sql`${cardSet.releasedAt} desc`).limit(1),
    priceStatus(db, gameId),
    db.select({ ready: sql<number>`count(${look.hash})::int`, total: sql<number>`count(*)::int` }).from(look)
      .where(and(eq(look.gameId, gameId), isNotNull(look.imageUrl))),
  ]);
  return { cards, newestSet: newest?.name ?? null, prices, scan };
}

export type Task = { task: "cards" | "prices" | "scanner"; sets?: string[] };

/** One button press on the Updates page. Returns a line to show. `more` means: call again to continue. */
export async function runUpdate(db: Db, gameId: string, { task, sets }: Task, started = Date.now()): Promise<{ text: string; more: boolean }> {
  let text = "";
  const log = (m: string) => { text = m; };
  if (task === "cards") await getGame(gameId).sync(db, { sets, log });
  else if (task === "prices") await updatePrices(db, gameId, { log });
  else {
    // Short rounds, so the page can show progress
    const { done, waiting } = await buildScanIndex(db, gameId, { limit: 1000, concurrency: 15, deadline: started + TIME_LIMIT_MS, log });
    return { text: waiting ? `${waiting} pictures to go` : "Scanner is ready", more: done > 0 && waiting > 0 };
  }
  return { text, more: false };
}
