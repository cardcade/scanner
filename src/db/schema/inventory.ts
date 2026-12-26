import { sql } from "drizzle-orm";
import {
  type AnyPgColumn, boolean, check, foreignKey, index, integer, numeric, pgTable, primaryKey, text, timestamp, unique,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { game, printing, printingFinish } from "./catalog";

/** Stock tables. They know nothing about any particular game. */

export const CONDITIONS = ["NM", "LP", "MP", "HP", "DMG"] as const;
export type Condition = (typeof CONDITIONS)[number];
/** "sale" is written by the POS, a separate project, when it processes an order. This app never sells. */
export const REASONS = ["intake", "sale", "move", "correction"] as const;

const conditionCheck = (col: AnyPgColumn) => sql`${col} in ('NM','LP','MP','HP','DMG')`;

export const sku = pgTable("sku", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  code: text().notNull().unique(), // MTG-FRC-21-NF-NM-EN
  printingId: integer().notNull().references(() => printing.id),
  finish: text().notNull(),
  condition: text().$type<Condition>().notNull(),
  language: text().notNull(),
}, (t) => [
  unique().on(t.printingId, t.finish, t.condition, t.language),
  foreignKey({ columns: [t.printingId, t.finish], foreignColumns: [printingFinish.printingId, printingFinish.finish] }),
  check("sku_condition", conditionCheck(t.condition)),
]);

export const location = pgTable("location", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  parentId: integer().references((): AnyPgColumn => location.id),
  name: text().notNull(),
  /** Set on the numbered boxes that cards are sorted into; null for every other level. */
  boxNumber: integer(),
  /** Staff marked this box full, so new cards go to the next one. */
  full: boolean().notNull().default(false),
}, (t) => [unique().on(t.parentId, t.name).nullsNotDistinct()]);

/** Current quantity. Maintained by a database trigger on stock_movement; never write to it directly. */
export const stockLevel = pgTable("stock_level", {
  skuId: integer().notNull().references(() => sku.id),
  locationId: integer().notNull().references(() => location.id),
  quantity: integer().notNull(),
}, (t) => [
  primaryKey({ columns: [t.skuId, t.locationId] }),
  index().on(t.locationId),
  check("stock_not_negative", sql`${t.quantity} >= 0`),
]);

export const intakeBatch = pgTable("intake_batch", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  gameId: text().notNull().references(() => game.id),
  source: text().notNull(), // who or where the cards came from
  status: text().$type<"draft" | "committed">().notNull().default("draft"),
  totalCost: numeric({ precision: 12, scale: 2 }),
  createdBy: text().notNull().references(() => user.id),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  committedBy: text().references(() => user.id),
  committedAt: timestamp({ withTimezone: true }),
}, (t) => [
  check("batch_status", sql`${t.status} in ('draft','committed')`),
  check("batch_cost", sql`${t.totalCost} >= 0`),
]);

export const intakeLine = pgTable("intake_line", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  batchId: integer().notNull().references(() => intakeBatch.id, { onDelete: "cascade" }),
  printingId: integer().notNull(),
  finish: text().notNull(),
  condition: text().$type<Condition>().notNull(),
  language: text().notNull(),
  quantity: integer().notNull(),
  locationId: integer().notNull().references(() => location.id),
  createdBy: text().notNull().references(() => user.id),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index().on(t.batchId),
  foreignKey({ columns: [t.printingId, t.finish], foreignColumns: [printingFinish.printingId, printingFinish.finish] }),
  check("line_condition", conditionCheck(t.condition)),
  check("line_quantity", sql`${t.quantity} > 0`),
]);

/** Permanent log. A trigger blocks edits and deletes; fix mistakes with a "correction" row. */
export const stockMovement = pgTable("stock_movement", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  skuId: integer().notNull().references(() => sku.id),
  locationId: integer().notNull().references(() => location.id),
  delta: integer().notNull(),
  reason: text().$type<(typeof REASONS)[number]>().notNull(),
  batchId: integer().references(() => intakeBatch.id),
  unitCost: numeric({ precision: 12, scale: 4 }),
  note: text(),
  staffId: text().notNull().references(() => user.id),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index().on(t.skuId, t.createdAt),
  index().on(t.batchId),
  check("movement_not_zero", sql`${t.delta} <> 0`),
  check("movement_reason", sql`${t.reason} in ('intake','sale','move','correction')`),
]);
