import { sql } from "drizzle-orm";
import {
  type AnyPgColumn, boolean, check, foreignKey, index, integer, numeric, pgTable, primaryKey, text, timestamp, unique, uniqueIndex,
} from "drizzle-orm/pg-core";
import type { Container } from "../../inventory/containers";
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

/** Someone whose cards the shop sells for them. Cards without an owner belong to the shop. */
export const owner = pgTable("owner", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("owner_name").on(sql`lower(${t.name})`)]);

/** How cards are sorted, where staff changed it from the standard. No owner: the shop's own cards. */
export const storageRule = pgTable("storage_rule", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  gameId: text().notNull().references(() => game.id),
  ownerId: integer().references(() => owner.id),
  /** The game's sort keys, most important first. The first two pick the box and column. */
  keys: text().array().notNull(),
  container: text().$type<Container>().notNull(),
  /** Separate boxes for each value of the first key, instead of everything together. */
  separate: boolean().notNull(),
}, (t) => [
  unique().on(t.gameId, t.ownerId).nullsNotDistinct(),
  check("rule_keys", sql`cardinality(${t.keys}) >= 2`),
  check("rule_container", sql`${t.container} in ('Box','Binder','Folder')`),
]);

export const location = pgTable("location", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  parentId: integer().references((): AnyPgColumn => location.id),
  name: text().notNull(),
  /** What staff call this box, binder or folder. Shown instead of `name`, which stays "Folder 1" to number the next one. */
  label: text(),
  /** Whose cards are kept here; null is the shop. Set on every level, so stock leads straight to its owner. */
  ownerId: integer().references(() => owner.id),
  /** Set on the numbered boxes, binders and folders that cards are sorted into; null for every other level. */
  boxNumber: integer(),
  /** The first two sort keys used inside this box, so a changed rule starts new boxes instead of mixing. */
  sortedBy: text(),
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
  /** Whose cards these are, when on consignment; null is the shop. */
  ownerId: integer().references(() => owner.id),
  source: text().notNull(), // who or where the cards came from
  status: text().$type<"draft" | "committed" | "deleted">().notNull().default("draft"),
  totalCost: numeric({ precision: 12, scale: 2 }),
  createdBy: text().notNull().references(() => user.id),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  committedBy: text().references(() => user.id),
  committedAt: timestamp({ withTimezone: true }),
  /** Deleted batches are hidden, not erased, because the stock log refers to them. */
  deletedBy: text().references(() => user.id),
  deletedAt: timestamp({ withTimezone: true }),
}, (t) => [
  check("batch_status", sql`${t.status} in ('draft','committed','deleted')`),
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
