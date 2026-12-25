import { mtg } from "./mtg";
import type { GameModule } from "./types";

/** Register new games here. See docs/adding-a-game.md. */
export const games: Record<string, GameModule> = { mtg };

export function getGame(id: string): GameModule {
  const game = Object.hasOwn(games, id) ? games[id] : undefined;
  if (!game) throw new Error(`Unknown game: ${id}`);
  return game;
}
