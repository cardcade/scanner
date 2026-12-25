import { boolean, integer, jsonb, pgTable, real, text } from "drizzle-orm/pg-core";
import { card, printing } from "./catalog";

export type MtgFace = {
  name: string; manaCost?: string; typeLine?: string; oracleText?: string; colors?: string[];
  power?: string; toughness?: string; loyalty?: string;
};

/** Magic-only facts about the game piece. */
export const mtgCard = pgTable("mtg_card", {
  cardId: integer().primaryKey().references(() => card.id),
  colors: text().array().notNull(),
  colorIdentity: text().array().notNull(),
  manaCost: text(),
  manaValue: real(),
  typeLine: text(),
  oracleText: text(),
  power: text(),
  toughness: text(),
  layout: text().notNull(),
  faces: jsonb().$type<MtgFace[]>(),
  /** Formats where the card is legal, restricted or banned. Missing means not legal. */
  legalities: jsonb().$type<Record<string, string>>().notNull(),
});

/** Magic-only facts about one printing. */
export const mtgPrinting = pgTable("mtg_printing", {
  printingId: integer().primaryKey().references(() => printing.id),
  frame: text(),
  borderColor: text(),
  frameEffects: text().array().notNull(),
  promoTypes: text().array().notNull(), // surgefoil, prerelease, serialized...
  fullArt: boolean().notNull(),
  textless: boolean().notNull(),
  oversized: boolean().notNull(),
  serialized: boolean().notNull(),
});
