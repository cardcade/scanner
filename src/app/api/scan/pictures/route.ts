import { getDb } from "@/db";
import { games } from "@/games";
import { loadScanIndex, scanIndexVersion } from "@/scan/load-index";
import { currentStaff } from "@/staff";

/** The fingerprint index. Phones keep a copy and only download it again when it changed. */
export async function GET(request: Request) {
  if (!(await currentStaff())) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const game = new URL(request.url).searchParams.get("game") ?? "";
  if (!Object.hasOwn(games, game)) return Response.json({ error: "Unknown game" }, { status: 400 });
  const version = await scanIndexVersion(getDb(), game);
  const headers = { ETag: `"${version}"`, "Cache-Control": "private, no-cache" };
  if (request.headers.get("if-none-match")?.includes(`"${version}"`)) return new Response(null, { status: 304, headers });
  // Sent in pieces: Vercel refuses single responses over 4.5 MB, and this is about 5 MB.
  const data = await loadScanIndex(getDb(), game, version);
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(out) {
      if (sent >= data.length) return out.close();
      out.enqueue(data.slice(sent, sent += 262_144));
    },
  });
  return new Response(body, { headers: { ...headers, "Content-Type": "application/octet-stream" } });
}
