import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import sharp from "sharp";
import type { Db } from "@/db";
import { look } from "@/db/schema";
import { fullImage, hash, toGray } from "./hash";

export async function hashPicture(file: Buffer): Promise<Buffer> {
  // failOn: a half-downloaded picture must be retried, not fingerprinted
  const { data, info } = await sharp(file, { failOn: "truncated" }).flatten({ background: "#111" }).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  const gray = toGray(data, info.width, info.height);
  return Buffer.from(hash(gray, fullImage(gray)).buffer);
}

async function download(url: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "CardDatabase/0.1" }, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const file = Buffer.from(await res.arrayBuffer());
      await sharp(file, { failOn: "truncated" }).stats();
      return file;
    } catch (e) {
      if (attempt === 4) throw e;
      await new Promise((r) => setTimeout(r, attempt * 1000));
    }
  }
}

/** Fingerprints pictures that have none yet, newest cards first. Stop and restart it whenever you like. */
export async function buildScanIndex(db: Db, gameId: string, options: {
  limit?: number; concurrency?: number;
  /** Stop starting new work after this time (ms since 1970), for places that limit how long a job may run. */
  deadline?: number;
  log: (message: string) => void; getPicture?: (url: string) => Promise<Buffer>;
}) {
  const { limit, concurrency = 10, deadline = Infinity, log, getPicture = download } = options;
  const todo = and(eq(look.gameId, gameId), isNotNull(look.imageUrl), isNull(look.hash));
  const waiting = await db.$count(look, todo);
  const newest = db.select({ id: look.id, url: look.imageUrl }).from(look).where(todo)
    .orderBy(sql`(select max(p.released_at) from printing p where p.look_id = ${look.id}) desc nulls last`, asc(look.id));
  const queue = await (limit ? newest.limit(limit) : newest);
  log(`${waiting} pictures to fingerprint${queue.length < waiting ? `, doing ${queue.length} now` : ""}`);
  let done = 0, failed = 0;
  for (let i = 0; i < queue.length && Date.now() < deadline; i += 200) {
    const ready: { id: number; url: string; hash: Buffer }[] = [];
    const chunk = queue.slice(i, i + 200);
    await Promise.all(Array.from({ length: concurrency }, async () => {
      for (let row = chunk.pop(); row; row = chunk.pop()) {
        try { ready.push({ id: row.id, url: row.url!, hash: await hashPicture(await getPicture(row.url!)) }); }
        catch (e) { failed++; log(`Skipped ${row.url}: ${(e as Error).message}`); }
      }
    }));
    // The URL check drops results for a picture that was replaced meanwhile.
    if (ready.length) await db.execute(sql`update look set hash = decode(v.h, 'hex'), hashed_at = now()
      from (values ${sql.join(ready.map((r) => sql`(${r.id}::int, ${r.url}::text, ${r.hash.toString("hex")}::text)`), sql`, `)}) v(id, url, h)
      where look.id = v.id and look.image_url = v.url`);
    done += ready.length;
    log(`${done} of ${queue.length} done${failed ? `, ${failed} failed (run again to retry)` : ""}`);
  }
  return { done, waiting: waiting - done };
}
