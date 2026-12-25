import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import { game, gameFinish } from "@/db/schema";
import { games } from ".";

/** Makes the database's list of games match the code. Runs with every migration. */
export async function seedGames(db: Db) {
  for (const g of Object.values(games)) {
    await db.insert(game).values({ id: g.id, name: g.name }).onConflictDoUpdate({ target: game.id, set: { name: g.name } });
    await db.insert(gameFinish).values(g.finishes.map((f, sort) => ({ gameId: g.id, code: f.code, name: f.name, sort })))
      .onConflictDoUpdate({ target: [gameFinish.gameId, gameFinish.code], set: { name: sql`excluded.name`, sort: sql`excluded.sort` } });
  }
}
