// bun run sync mtg                     everything
// bun run sync mtg --set hob,hoc       just these sets, for a new release
// bun run sync mtg --file cards.jsonl.gz
import { parseArgs } from "node:util";
import { connect } from "@/db";
import { games, getGame } from "@/games";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { file: { type: "string" }, set: { type: "string" } } });
if ((values.file || values.set) && positionals.length !== 1) throw new Error("--file and --set need exactly one game, e.g. bun run sync mtg --set hob");
const sets = values.set?.toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
if (sets?.some((s) => !/^[a-z0-9]{2,10}$/.test(s))) throw new Error("Set codes look like: hob or hob,hoc");
const { db, pool } = connect();
try {
  for (const id of positionals.length ? positionals : Object.keys(games)) {
    await getGame(id).sync(db, { file: values.file, sets, log: (m) => console.log(`[${id}] ${m}`) });
  }
} finally {
  await pool.end();
}
