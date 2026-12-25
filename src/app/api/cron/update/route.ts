import { createHash, timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { games } from "@/games";
import { buildScanIndex } from "@/scan/index-builder";
import { TIME_LIMIT_MS } from "@/updates";

export const maxDuration = 300;
const digest = (v: string) => createHash("sha256").update(v).digest();

/** Weekly: new cards, then their scanner pictures. Vercel calls this with the secret (see vercel.json). */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`)))
    return new Response("Unauthorized", { status: 401 });
  const deadline = Date.now() + TIME_LIMIT_MS;
  for (const game of Object.values(games)) {
    const log = (m: string) => console.log(`[${game.id}] ${m}`);
    await game.sync(getDb(), { log });
    await buildScanIndex(getDb(), game.id, { deadline, limit: 5000, concurrency: 15, log });
  }
  return Response.json({ ok: true });
}
