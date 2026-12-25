import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import pg from "pg";
import * as schema from "./schema";

/** Works for Neon, the local database and the in-memory test database. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export function connect(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  const pool = new pg.Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX ?? 5) });
  // Neon closes idle connections; without a listener that would crash the process.
  pool.on("error", (e) => console.error("Idle database connection closed:", e.message));
  return { db: drizzle(pool, { schema, casing: "snake_case" }) as Db, pool };
}

const cache = globalThis as unknown as { __db?: ReturnType<typeof connect> };
export function getDb(): Db {
  return (cache.__db ??= connect()).db;
}
