// bun run prices [mtg] [--full | --file list.json.gz]   Replaces market prices with today's.
// --full asks Card Kingdom itself, for the few prices the daily source leaves out. That works from the shop's computer, not from Vercel.
import { parseArgs } from "node:util";
import { connect } from "@/db";
import { games, getGame } from "@/games";
import { updatePrices } from "@/pricing/update";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { file: { type: "string" }, full: { type: "boolean" } } });
if (values.file && positionals.length !== 1) throw new Error("--file needs exactly one game, e.g. bun run prices mtg --file list.json.gz");
const { db, pool } = connect();
try {
  for (const id of positionals.length ? positionals : Object.keys(games).filter((g) => games[g].prices))
    await updatePrices(db, getGame(id).id, { file: values.file, full: values.full, log: (m) => console.log(`[${id}] ${m}`) });
} finally {
  await pool.end();
}
