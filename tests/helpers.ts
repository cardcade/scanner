import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { gzipSync } from "node:zlib";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { seedGames } from "@/games/seed";
import type { ScryfallCard } from "@/games/mtg/map";

let template: Promise<PGlite> | undefined;

/** A fresh database for each test, copied from one that already has the tables. */
export async function testDb() {
  const client = (await (await (template ??= createTemplate())).clone()) as PGlite;
  process.exitCode = 0; // PGlite sets 99 during setup, which would make a passing run look failed
  return drizzle(client, { schema, casing: "snake_case" }) as unknown as Db;
}

async function createTemplate() {
  const client = new PGlite({ extensions: { pg_trgm } });
  const db = drizzle(client, { schema, casing: "snake_case" });
  await migrate(db, { migrationsFolder: "drizzle" });
  await seedGames(db as unknown as Db);
  await db.insert(schema.user).values({ id: "staff", name: "Staff", email: "staff@example.com" });
  return client;
}

let n = 0;
export function rawCard(over: Partial<ScryfallCard> = {}): ScryfallCard {
  n++;
  return {
    id: `print-${n}`, oracle_id: `oracle-${n}`, name: `Card ${n}`, lang: "en", layout: "normal", games: ["paper"],
    finishes: ["nonfoil", "foil"], set: "tst", set_name: "Test Set", set_type: "expansion", collector_number: String(n),
    released_at: "2026-01-01", rarity: "rare", colors: ["U"], color_identity: ["U"], cmc: 2, mana_cost: "{1}{U}",
    type_line: "Creature", legalities: { modern: "legal", vintage: "not_legal" },
    image_uris: { small: "s.jpg", normal: "n.jpg" }, tcgplayer_id: 1000 + n, ...over,
  };
}

export function bulkFile(cards: unknown[]) {
  const file = join(mkdtempSync(join(tmpdir(), "bulk-")), "cards.jsonl.gz");
  writeFileSync(file, gzipSync(cards.map((c) => JSON.stringify(c)).join("\n")));
  return file;
}
