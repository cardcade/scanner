import { sql } from "drizzle-orm";
import {
  boolean, customType, date, foreignKey, index, integer, pgTable, primaryKey, smallint, text, timestamp, unique,
} from "drizzle-orm/pg-core";

/** Shared card catalog. Anything only one game has belongs in that game's own tables. */

export const game = pgTable("game", {
  id: text().primaryKey(), // "mtg", "riftbound"
  name: text().notNull(),
});

export const gameFinish = pgTable("game_finish", {
  gameId: text().notNull().references(() => game.id),
  code: text().notNull(),
  name: text().notNull(),
  sort: smallint().notNull(),
}, (t) => [primaryKey({ columns: [t.gameId, t.code] })]);

export const cardSet = pgTable("card_set", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  gameId: text().notNull().references(() => game.id),
  code: text().notNull(), // lowercase
  name: text().notNull(),
  setType: text(),
  releasedAt: date(),
}, (t) => [unique().on(t.gameId, t.code)]);

export const card = pgTable("card", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  gameId: text().notNull().references(() => game.id),
  sourceId: text().notNull(),
  name: text().notNull(),
  searchName: text().notNull(),
}, (t) => [
  unique().on(t.gameId, t.sourceId),
  index("card_search_trgm").using("gin", sql`${t.searchName} gin_trgm_ops`),
]);

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/**
 * One distinct picture, as a camera sees it. Printings that cannot be told apart by their picture share a look.
 * `hash` is the scanner's fingerprint of `imageUrl`; null means it still has to be made.
 */
export const look = pgTable("look", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  gameId: text().notNull().references(() => game.id),
  cardId: integer().notNull().references(() => card.id),
  key: text().notNull(),
  imageUrl: text(),
  hash: bytea(),
  hashedAt: timestamp({ withTimezone: true }),
}, (t) => [unique().on(t.gameId, t.key)]);

export const printing = pgTable("printing", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  gameId: text().notNull().references(() => game.id),
  cardId: integer().notNull().references(() => card.id),
  setId: integer().notNull().references(() => cardSet.id),
  lookId: integer().references(() => look.id),
  sourceId: text().notNull(),
  collectorNumber: text().notNull(), // text on purpose: "319★", "36b", "WAR-28"
  defaultLanguage: text().notNull().default("en"),
  rarity: text(),
  artist: text(),
  /** Name printed on the card when it differs from the card's real name. */
  altName: text(),
  searchAltName: text(),
  imageSmall: text(),
  imageNormal: text(),
  releasedAt: date(),
  /** False once the source stops listing it. Rows are kept because stock may point here. */
  active: boolean().notNull().default(true),
}, (t) => [
  unique().on(t.gameId, t.sourceId),
  index().on(t.setId, t.collectorNumber),
  index().on(t.cardId),
  index().on(t.lookId),
  index("printing_alt_trgm").using("gin", sql`${t.searchAltName} gin_trgm_ops`),
]);

/** Finishes that really exist for a printing. SKUs and intake lines must point at one of these. */
export const printingFinish = pgTable("printing_finish", {
  printingId: integer().notNull().references(() => printing.id),
  finish: text().notNull(),
}, (t) => [primaryKey({ columns: [t.printingId, t.finish] })]);

/** Marketplace IDs. `finish` is "" when the ID covers every finish. */
export const externalId = pgTable("external_id", {
  printingId: integer().notNull().references(() => printing.id),
  provider: text().notNull(),
  finish: text().notNull().default(""),
  value: text().notNull(),
}, (t) => [
  primaryKey({ columns: [t.printingId, t.provider, t.finish] }),
  index().on(t.provider, t.value),
]);
