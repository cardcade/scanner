import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { and, eq, getTableColumns, or, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { Db } from "@/db";
import { card, cardSet, externalId, look, printing, printingFinish } from "@/db/schema/catalog";
import { mtgCard, mtgPrinting } from "@/db/schema/mtg";
import type { SyncOptions } from "../types";
import { mapScryfallCard, type MappedCard, type ScryfallCard } from "./map";

const GAME = "mtg";
const CHUNK = 1000;
const HEADERS = { "User-Agent": "CardDatabase/0.1", Accept: "application/json;q=0.9,*/*;q=0.8" };

async function openBulk(file?: string): Promise<Readable> {
  if (file) return createReadStream(file);
  const list = await fetch("https://api.scryfall.com/bulk-data", { headers: HEADERS });
  if (!list.ok) throw new Error(`Scryfall bulk list failed: HTTP ${list.status}`);
  const { data } = (await list.json()) as { data: { type: string; jsonl_download_uri: string }[] };
  const uri = data.find((d) => d.type === "default_cards")?.jsonl_download_uri;
  if (!uri) throw new Error("Scryfall no longer lists default_cards as JSONL");
  const res = await fetch(uri, { headers: HEADERS });
  if (!res.ok || !res.body) throw new Error(`Scryfall download failed: HTTP ${res.status}`);
  return Readable.fromWeb(res.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
}

/** Every printing in the given sets, page by page. Much smaller than the full file. */
async function* readSets(sets: string[]): AsyncGenerator<ScryfallCard> {
  const q = `(${sets.map((s) => `e:${s}`).join(" or ")}) game:paper`;
  let next: string | undefined = `https://api.scryfall.com/cards/search?${new URLSearchParams({
    q, unique: "prints", order: "set", include_extras: "true", include_variations: "true" })}`;
  while (next) {
    const res: Response = await fetch(next, { headers: HEADERS });
    if (res.status === 404) throw new Error(`Scryfall has no cards for: ${sets.join(", ")}`);
    if (!res.ok) throw new Error(`Scryfall search failed: HTTP ${res.status}`);
    const page = (await res.json()) as { data: ScryfallCard[]; has_more: boolean; next_page?: string };
    yield* page.data;
    next = page.has_more ? page.next_page : undefined;
    if (next) await new Promise((r) => setTimeout(r, 600)); // stay well inside Scryfall's request limit
  }
}

async function* readCards(file?: string): AsyncGenerator<ScryfallCard> {
  const source = await openBulk(file);
  const gunzip = createGunzip();
  source.on("error", (e) => gunzip.destroy(e)); // a dropped download must fail, not look finished
  for await (const line of createInterface({ input: source.pipe(gunzip), crlfDelay: Infinity })) {
    const json = line.trim();
    if (json) yield JSON.parse(json);
  }
}

/** Update every column except the key, but only when something changed (keeps reruns cheap). */
function onChange<T extends PgTable>(table: T, keys: string[]) {
  const cols = Object.entries(getTableColumns(table)).filter(([k, c]) => !keys.includes(k) && !c.generatedIdentity);
  const name = (k: string) => k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
  const set = Object.fromEntries(cols.map(([k]) => [k, sql.raw(`excluded."${name(k)}"`)])) as Record<string, SQL>;
  const changed = or(...cols.map(([k, c]) => sql`${c} is distinct from ${sql.raw(`excluded."${name(k)}"`)}`));
  return { set: set as never, setWhere: changed };
}

const uniqueBy = <T,>(rows: T[], key: (row: T) => string | number) => [...new Map(rows.map((r) => [key(r), r])).values()];

async function saveChunk(db: Db, rows: MappedCard[], setIds: Map<string, number>) {
  await db.transaction(async (tx) => {
    const sets = uniqueBy(rows.map((r) => r.set), (s) => s.code);
    for (const s of await tx.insert(cardSet).values(sets.map((s) => ({ ...s, gameId: GAME })))
      .onConflictDoUpdate({ target: [cardSet.gameId, cardSet.code], set: { name: sql`excluded.name`, setType: sql`excluded.set_type` } })
      .returning({ id: cardSet.id, code: cardSet.code })) setIds.set(s.code, s.id);

    // Reversible printings carry partial card facts, so they may add a card but never overwrite one.
    const regular = uniqueBy(rows.filter((r) => !r.reversible), (r) => r.card.sourceId);
    const partial = uniqueBy(rows.filter((r) => r.reversible), (r) => r.card.sourceId);
    const cardRow = (r: MappedCard) => ({ ...r.card, gameId: GAME });
    if (regular.length) await tx.insert(card).values(regular.map(cardRow))
      .onConflictDoUpdate({ target: [card.gameId, card.sourceId], ...onChange(card, ["gameId", "sourceId"]) });
    if (partial.length) await tx.insert(card).values(partial.map(cardRow)).onConflictDoNothing();

    const sourceIds = [...new Set(rows.map((r) => r.card.sourceId))];
    const cardIds = new Map((await tx.select({ id: card.id, s: card.sourceId }).from(card)
      .where(and(eq(card.gameId, GAME), sql`${card.sourceId} in ${sourceIds}`))).map((r) => [r.s, r.id]));
    const detailRow = (r: MappedCard) => ({ ...r.details, cardId: cardIds.get(r.card.sourceId)! });
    if (regular.length) await tx.insert(mtgCard).values(regular.map(detailRow))
      .onConflictDoUpdate({ target: mtgCard.cardId, ...onChange(mtgCard, ["cardId"]) });
    if (partial.length) await tx.insert(mtgCard).values(partial.map(detailRow)).onConflictDoNothing();

    const looks = uniqueBy(rows, (r) => r.lookKey);
    await tx.insert(look).values(looks.map((r) => ({ gameId: GAME, key: r.lookKey, cardId: cardIds.get(r.card.sourceId)! })))
      .onConflictDoNothing();
    const lookIds = new Map((await tx.select({ id: look.id, key: look.key }).from(look)
      .where(and(eq(look.gameId, GAME), sql`${look.key} in ${looks.map((r) => r.lookKey)}`))).map((l) => [l.key, l.id]));

    await tx.insert(printing).values(rows.map((r) => ({
      ...r.printing, gameId: GAME, active: true, lookId: lookIds.get(r.lookKey)!, cardId: cardIds.get(r.card.sourceId)!, setId: setIds.get(r.set.code)!,
    }))).onConflictDoUpdate({ target: [printing.gameId, printing.sourceId], ...onChange(printing, ["gameId", "sourceId"]) });
    const printingIds = new Map((await tx.select({ id: printing.id, s: printing.sourceId }).from(printing)
      .where(and(eq(printing.gameId, GAME), sql`${printing.sourceId} in ${rows.map((r) => r.printing.sourceId)}`)))
      .map((r) => [r.s, r.id]));
    const idOf = (r: MappedCard) => printingIds.get(r.printing.sourceId)!;

    await tx.insert(mtgPrinting).values(rows.map((r) => ({ ...r.printingDetails, printingId: idOf(r) })))
      .onConflictDoUpdate({ target: mtgPrinting.printingId, ...onChange(mtgPrinting, ["printingId"]) });
    await tx.insert(printingFinish).values(rows.flatMap((r) => r.finishes.map((finish) => ({ printingId: idOf(r), finish }))))
      .onConflictDoNothing();
    const ids = rows.flatMap((r) => r.externalIds.map((e) => ({ ...e, printingId: idOf(r) })));
    if (ids.length) await tx.insert(externalId).values(ids).onConflictDoUpdate({
      target: [externalId.printingId, externalId.provider, externalId.finish], ...onChange(externalId, ["printingId", "provider", "finish"]),
    });
  });
}

export async function syncScryfall(db: Db, { file, sets, log }: SyncOptions) {
  const setIds = new Map<string, number>();
  const seen = new Set<string>();
  let read = 0, chunk: MappedCard[] = [];
  const flush = async () => {
    if (chunk.length) await saveChunk(db, chunk, setIds);
    chunk = [];
    log(`${seen.size} paper printings saved (${read} records read)`);
  };
  for await (const raw of sets?.length ? readSets(sets) : readCards(file)) {
    read++;
    const mapped = mapScryfallCard(raw);
    if (!mapped || seen.has(raw.id)) continue;
    seen.add(raw.id);
    if (chunk.push(mapped) === CHUNK) await flush();
  }
  await flush();

  await db.execute(sql`update card_set s set released_at = p.d
    from (select set_id, min(released_at) d from printing group by set_id) p
    where p.set_id = s.id and s.game_id = ${GAME} and s.released_at is distinct from p.d`);

  // Each look is fingerprinted from one picture. If that picture is replaced, it has to be fingerprinted again.
  await db.execute(sql`update look l set image_url = p.url, hash = null, hashed_at = null
    from (select distinct on (look_id) look_id, image_small url from printing
      where game_id = ${GAME} and image_small is not null order by look_id, id) p
    where p.look_id = l.id and l.image_url is distinct from p.url`);

  if (sets?.length) return log(`Done: ${seen.size} printings from ${sets.join(", ")}`);

  // Retire (never delete) printings Scryfall dropped. Skip if the file looks cut short.
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(printing)
    .where(and(eq(printing.gameId, GAME), eq(printing.active, true)));
  if (seen.size < n * 0.95) throw new Error(`Only ${seen.size} of ${n} known printings were in the file; not retiring any.`);
  const retired = await db.update(printing).set({ active: false })
    .where(and(eq(printing.gameId, GAME), eq(printing.active, true), sql`not (${printing.sourceId} = any(${sql.param([...seen])}::text[]))`))
    .returning({ id: printing.id });
  log(`Done: ${seen.size} printings, ${retired.length} retired`);
}
