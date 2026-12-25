import { expect, test } from "bun:test";
import sharp from "sharp";
import { GET as weekly } from "@/app/api/cron/update/route";
import { syncScryfall } from "@/games/mtg/sync";
import { refreshPricesIfOld } from "@/pricing/update";
import { runUpdate, updateStatus } from "@/updates";
import { bulkFile, rawCard, testDb } from "./helpers";

test("the weekly job refuses callers without the secret", async () => {
  const call = (auth?: string) => weekly(new Request("http://x/api/cron/update", { headers: auth ? { authorization: auth } : {} }));
  delete process.env.CRON_SECRET;
  expect((await call("Bearer undefined")).status).toBe(401);
  process.env.CRON_SECRET = "s3cret";
  try { for (const a of [undefined, "Bearer wrong", "s3cret"]) expect((await call(a)).status).toBe(401); } finally { delete process.env.CRON_SECRET; }
});

test("preparing the scanner reports progress and gives up on pictures that keep failing", async () => {
  const db = await testDb();
  await syncScryfall(db, { file: bulkFile([rawCard({ image_uris: { thumb: "https://x/good" } }), rawCard({ image_uris: { thumb: "https://x/bad" } })]), log: () => {} });
  const picture = await sharp({ create: { width: 146, height: 204, channels: 3, background: "#456" } }).png().toBuffer();
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => (url.endsWith("bad") ? new Response("", { status: 404 }) : new Response(new Uint8Array(picture)))) as unknown as typeof fetch;
  try {
    expect(await runUpdate(db, "mtg", { task: "scanner" })).toEqual({ text: "1 pictures to go", more: true });
    expect((await updateStatus(db, "mtg")).scan).toEqual({ ready: 1, total: 2 });
    expect((await runUpdate(db, "mtg", { task: "scanner" })).more).toBe(false);
  } finally { globalThis.fetch = real; }
}, 40_000);

test("prices are not fetched before there are cards", async () => {
  expect(await refreshPricesIfOld(await testDb(), "mtg", async () => { throw new Error("should not run"); })).toBe(false);
});
