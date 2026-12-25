import { foreignKey, integer, numeric, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { game, printingFinish } from "./catalog";

const money = () => numeric({ precision: 12, scale: 2 });

/** Today's market prices only. Each update replaces them; no history is kept. */
export const marketPrice = pgTable("market_price", {
  printingId: integer().notNull(),
  finish: text().notNull(),
  nm: money().notNull(),
  lp: money(),
  mp: money(),
  hp: money(),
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
