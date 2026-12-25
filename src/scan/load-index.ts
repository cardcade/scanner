import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { look } from "@/db/schema";
import { HASH_BYTES } from "./hash";
import { RECORD_WORDS } from "./match";

const ready = (gameId: string) => and(eq(look.gameId, gameId), isNotNull(look.hash));

/** Changes whenever the index does. Cheap, so phones can ask it on every start. */
export async function scanIndexVersion(db: Db, gameId: string): Promise<string> {
  const [{ version }] = await db.select({
    version: sql<string>`count(*) || '-' || coalesce(extract(epoch from max(${look.hashedAt})), 0)`,
  }).from(look).where(ready(gameId));
  return version;
}

const cache = new Map<string, { version: string; data: Uint8Array<ArrayBuffer> }>();

/** The whole index as sent to phones: see RECORD_WORDS in match.ts for the layout. */
export async function loadScanIndex(db: Db, gameId: string, version: string) {
  const hit = cache.get(gameId);
  if (hit?.version === version) return hit.data;
  const rows = await db.select({ id: look.id, cardId: look.cardId, hash: look.hash }).from(look).where(ready(gameId)).orderBy(asc(look.id));
  const words = new Uint32Array(rows.length * RECORD_WORDS);
  const bytes = new Uint8Array(words.buffer);
  rows.forEach((r, i) => {
    words[i * RECORD_WORDS] = r.id;
    words[i * RECORD_WORDS + 1] = r.cardId;
    bytes.set(r.hash!.subarray(0, HASH_BYTES), (i * RECORD_WORDS + 2) * 4);
  });
  cache.set(gameId, { version, data: bytes });
  return bytes;
}
