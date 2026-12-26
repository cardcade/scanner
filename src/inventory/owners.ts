import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { location, marketPrice, owner, sku, stockLevel } from "@/db/schema";
import { ownerRoot } from "./boxes";
import { InventoryError } from "./error";

/** Consignors: people whose cards the shop keeps and sells for them. */

async function checkName(db: Db, name: string, except = 0) {
  const [taken] = await db.select().from(owner).where(and(sql`lower(${owner.name}) = lower(${name})`, ne(owner.id, except)));
  if (taken) throw new InventoryError(`${taken.name} is already in the list.`);
}

export async function addOwner(db: Db, name: string) {
  await checkName(db, name);
  const [row] = await db.insert(owner).values({ name }).returning({ id: owner.id });
  return row.id;
}

export async function renameOwner(db: Db, id: number, name: string) {
  await db.transaction(async (tx) => {
    await checkName(tx as Db, name, id);
    await tx.update(owner).set({ name }).where(eq(owner.id, id));
    await tx.update(location).set({ name: ownerRoot(name) }).where(and(eq(location.ownerId, id), isNull(location.parentId)));
  });
}

/** Everyone, with how many of their cards are in stock and what those are worth at sell and buylist prices. */
export async function listOwners(db: Db) {
  const stock = await db.select({
    ownerId: location.ownerId, cards: sql<number>`sum(${stockLevel.quantity})::int`,
    value: sql<number>`coalesce(sum(${stockLevel.quantity} * ${marketPrice.price}), 0)::float`,
    buyValue: sql<number>`coalesce(sum(${stockLevel.quantity} * ${marketPrice.buyPrice}), 0)::float`,
  }).from(stockLevel).innerJoin(location, eq(location.id, stockLevel.locationId)).innerJoin(sku, eq(sku.id, stockLevel.skuId))
    .leftJoin(marketPrice, and(eq(marketPrice.printingId, sku.printingId), eq(marketPrice.finish, sku.finish)))
    .groupBy(location.ownerId);
  const by = new Map(stock.map((s) => [s.ownerId, s]));
  return (await db.select().from(owner)).map((o) => ({ ...o, cards: by.get(o.id)?.cards ?? 0, value: by.get(o.id)?.value ?? 0, buyValue: by.get(o.id)?.buyValue ?? 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
