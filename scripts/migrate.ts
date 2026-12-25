import { migrate } from "drizzle-orm/node-postgres/migrator";
import { connect } from "@/db";
import { seedGames } from "@/games/seed";

const { db, pool } = connect();
await migrate(db as never, { migrationsFolder: "drizzle" });
await seedGames(db);
await pool.end();
console.log("Database is up to date.");
