import { foreignKey, integer, numeric, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { game, printingFinish } from "./catalog";

/** Today's Near Mint prices only, used for every condition. Each update replaces them; no history is kept. */
export const marketPrice = pgTable("market_price", {
  printingId: integer().notNull(),
  finish: text().notNull(),
  /** What the store sells it for. */
  price: numeric("nm", { precision: 12, scale: 2 }),
  /** What the store pays for it (its buylist); null when it is not buying. */
  buyPrice: numeric("buy", { precision: 12, scale: 2 }),
}, (t) => [
  primaryKey({ columns: [t.printingId, t.finish] }),
  foreignKey({ columns: [t.printingId, t.finish], foreignColumns: [printingFinish.printingId, printingFinish.finish] }),
]);

/** When each game's prices were last replaced. `startedAt` stops two updates running at once. */
export const priceUpdate = pgTable("price_update", {
  gameId: text().primaryKey().references(() => game.id),
  source: text().notNull(),
  /** The date the price list itself carries. */
  listDate: text(),
  startedAt: timestamp({ withTimezone: true }),
  finishedAt: timestamp({ withTimezone: true }),
});
