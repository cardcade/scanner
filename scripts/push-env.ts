// bun run vercel:env   Copies the live settings from .env.vercel to the linked Vercel project, without showing them.
// A separate file, so the test database in .env can never end up on the live site.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const read = (file: string): Record<string, string | undefined> => (existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {});
if (!existsSync(".env.vercel")) throw new Error("Create .env.vercel with your live DATABASE_URL and BETTER_AUTH_SECRET first (see docs/deploy.md).");
if (!existsSync(".vercel/project.json")) throw new Error("Connect this folder to Vercel first: bunx vercel login, then bunx vercel link");
const { DATABASE_URL, BETTER_AUTH_SECRET } = read(".env.vercel");
if (DATABASE_URL && DATABASE_URL === read(".env").DATABASE_URL) throw new Error(".env.vercel has the same database as .env. The live site needs its own.");
if (!DATABASE_URL || !/^postgres(ql)?:\/\//.test(DATABASE_URL) || /@(localhost|127\.0\.0\.1)/.test(DATABASE_URL))
  throw new Error("Put your Neon connection string after DATABASE_URL= in .env.vercel first.");
if (!BETTER_AUTH_SECRET || BETTER_AUTH_SECRET.length < 32) throw new Error("BETTER_AUTH_SECRET in .env.vercel must be at least 32 characters.");

const values = { DATABASE_URL, BETTER_AUTH_SECRET, CRON_SECRET: randomBytes(32).toString("hex") };
for (const [name, value] of Object.entries(values)) {
  // Sent through stdin so the value never appears in the command line or shell history.
  const run = spawnSync("bunx", ["vercel", "env", "add", name, "production", "--sensitive", "--force", "--yes"],
    { input: value, stdio: ["pipe", "ignore", "inherit"] });
  if (run.status !== 0) throw new Error(`Could not save ${name}. Did you run: bunx vercel link`);
  console.log(`Saved ${name}`);
}
