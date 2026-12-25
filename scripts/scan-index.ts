// bun run scan:index mtg [--limit 5000]   Safe to stop and restart.
import { parseArgs } from "node:util";
import { connect } from "@/db";
import { getGame } from "@/games";
import { buildScanIndex } from "@/scan/index-builder";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { limit: { type: "string" }, concurrency: { type: "string" } } });
const number = (v?: string) => {
  if (v === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(v)) throw new Error("--limit and --concurrency must be whole numbers");
  return Number(v);
};
const { db, pool } = connect();
try {
  await buildScanIndex(db, getGame(positionals[0] ?? "mtg").id, {
    limit: number(values.limit), concurrency: number(values.concurrency), log: (m) => console.log(m),
  });
} finally {
  await pool.end();
}
