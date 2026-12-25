import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { priceUpdate, printing } from "@/db/schema";
import { getGame } from "@/games";

const STALE_HOURS = 12;

/** Replaces a game's prices with today's list, all at once: staff never see half an update. */
export async function updatePrices(db: Db, gameId: string, options: { file?: string; log?: (m: string) => void } = {}) {
  const { prices } = getGame(gameId);
  if (!prices) throw new Error(`${gameId} has no price source yet`);
  const { listDate, rows } = await prices.load(options.file);
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`create temp table new_price (source_id text, finish text, nm numeric, lp numeric, mp numeric, hp numeric) on commit drop`);
    for (let i = 0; i < rows.length; i += 20_000)
      await tx.execute(sql`insert into new_price select * from json_to_recordset(${JSON.stringify(rows.slice(i, i + 20_000))}::json)
        as r("sourceId" text, finish text, nm numeric, lp numeric, mp numeric, hp numeric)`);
    await tx.execute(sql`create temp table matched on commit drop as
      select p.id printing_id, f.finish, n.nm, n.lp, n.mp, n.hp from new_price n
      join printing p on p.game_id = ${gameId} and p.source_id = n.source_id
      join printing_finish f on f.printing_id = p.id and f.finish = n.finish`);
    const [{ now, before }] = await query<{ now: number; before: number }>(tx as Db, sql`select (select count(*)::int from matched) now,
      (select count(*)::int from market_price m join printing p on p.id = m.printing_id where p.game_id = ${gameId}) before`);
    // A broken or cut-off list must not wipe good prices.
    if (!now || now < before / 2) throw new Error(`The price list only covers ${now} of ${before} priced cards; keeping the old prices.`);
    await tx.execute(sql`delete from market_price m using printing p where p.id = m.printing_id and p.game_id = ${gameId}
      and not exists (select 1 from matched x where x.printing_id = m.printing_id and x.finish = m.finish)`);
    // Only touches prices that changed, so daily updates do not make the database grow.
    await tx.execute(sql`insert into market_price as m (printing_id, finish, nm, lp, mp, hp) select * from matched
      on conflict (printing_id, finish) do update set nm = excluded.nm, lp = excluded.lp, mp = excluded.mp, hp = excluded.hp
      where (m.nm, m.lp, m.mp, m.hp) is distinct from (excluded.nm, excluded.lp, excluded.mp, excluded.hp)`);
    const done = { source: prices.source, listDate, finishedAt: new Date() };
    await tx.insert(priceUpdate).values({ gameId, ...done }).onConflictDoUpdate({ target: priceUpdate.gameId, set: done });
    return now;
  });
  options.log?.(`${result} ${prices.source} prices from ${listDate}`);
}

async function query<T>(db: Db, q: ReturnType<typeof sql>) {
  return ((await db.execute(q)) as unknown as { rows: T[] }).rows;
}

/** Called while staff browse: fetches new prices when the current ones are old. One update runs at a time. */
export async function refreshPricesIfOld(db: Db, gameId: string, run = updatePrices): Promise<boolean> {
  const { prices } = getGame(gameId);
  if (!prices) return false;
  const [anyCard] = await db.select({ id: printing.id }).from(printing).where(eq(printing.gameId, gameId)).limit(1);
  if (!anyCard) return false; // nothing to price before the first card update
  await db.insert(priceUpdate).values({ gameId, source: prices.source }).onConflictDoNothing();
  const ago = (interval: string) => sql`now() - ${interval}::interval`;
  const claimed = await db.update(priceUpdate).set({ startedAt: sql`now()` }).where(and(
    eq(priceUpdate.gameId, gameId),
    or(isNull(priceUpdate.finishedAt), lt(priceUpdate.finishedAt, ago(`${STALE_HOURS} hours`))),
    or(isNull(priceUpdate.startedAt), lt(priceUpdate.startedAt, ago("30 minutes"))), // also the wait after a failure
  )).returning({ id: priceUpdate.gameId });
  if (!claimed.length) return false;
  await run(db, gameId);
  return true;
}

export async function priceStatus(db: Db, gameId: string) {
  const [row] = await db.select().from(priceUpdate).where(eq(priceUpdate.gameId, gameId));
  return row?.listDate ? `${row.source} prices from ${row.listDate}` : "Prices are being fetched for the first time";
}
