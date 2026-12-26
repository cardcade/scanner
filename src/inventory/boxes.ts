import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "@/db";
import { card, cardSet, intakeBatch, intakeLine, location, owner, printing, storageRule } from "@/db/schema";
import { getGame } from "@/games";
import { CONTAINERS } from "./containers";
import { InventoryError } from "./error";
import { compareRank, getRule, type Rank, type Rule, type Shelf, shelvesFor } from "./rules";

/**
 * Sorted boxes: "Magic Rare & Mythic > Box 2 > Blue", or for a consignor "Ana (consignment) > Magic > Folder 1 > Common, Red".
 * The storage rule decides group and column; staff say when a box is full.
 * Changing a group's boxes always locks the group first, so two people cannot open the same box twice.
 */

type NewLocation = typeof location.$inferInsert;

async function upsert(tx: Db, values: NewLocation): Promise<number> {
  const [row] = await tx.insert(location).values(values).onConflictDoUpdate({
    target: [location.parentId, location.name], set: { name: sql`excluded.name` },
  }).returning({ id: location.id });
  return row.id;
}

type BoxKind = Pick<NewLocation, "ownerId" | "sortedBy"> & { container: string };
/** "Box 12" is a "Box". */
export const containerOf = (name: string) => name.replace(/ \d+$/, "");

/** The first box of this kind with room, or a new one after the last. Call with the group locked. */
async function openBox(tx: Db, groupId: number, { container, sortedBy, ownerId }: BoxKind): Promise<number> {
  const boxes = (await tx.select().from(location)
    .where(and(eq(location.parentId, groupId), isNotNull(location.boxNumber))).orderBy(asc(location.boxNumber)))
    .filter((b) => containerOf(b.name) === container);
  const open = boxes.find((b) => !b.full && b.sortedBy === sortedBy);
  if (open) return open.id;
  const boxNumber = (boxes.at(-1)?.boxNumber ?? 0) + 1;
  return upsert(tx, { parentId: groupId, name: `${container} ${boxNumber}`, boxNumber, sortedBy, ownerId });
}

export const ownerRoot = (name: string) => `${name} (consignment)`;

/** Where a card goes now. Everything of a consignor is under their own location. Call inside a transaction. */
export async function place(tx: Db, shelf: Shelf, rule: Rule, ownerId: number | null): Promise<number> {
  let parentId: number | null = null;
  if (ownerId !== null) {
    const [who] = await tx.select().from(owner).where(eq(owner.id, ownerId)).for("share"); // no renaming meanwhile
    parentId = await upsert(tx, { parentId: null, name: ownerRoot(who.name), ownerId });
  }
  const groupId = await upsert(tx, { parentId, name: shelf.group, ownerId }); // the update also locks the group
  const boxId = await openBox(tx, groupId, { container: rule.container, sortedBy: rule.keys.slice(0, 2).join(), ownerId });
  return upsert(tx, { parentId: boxId, name: shelf.column, ownerId });
}

/** Gives lines a new place under the current rule, in the order given. */
export async function placeLines(tx: Db, gameId: string, ownerId: number | null, lines: { id: number; printingId: number }[]) {
  if (!lines.length) return;
  const rule = await getRule(tx, gameId, ownerId);
  const shelves = await shelvesFor(tx, gameId, ownerId, lines.map((l) => l.printingId));
  // Sorted so that two people placing cards lock the groups in the same order.
  const groups = [...Map.groupBy(lines, (l) => `${shelves.get(l.printingId)!.group}|${shelves.get(l.printingId)!.column}`)]
    .sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [, same] of groups) {
    const locationId = await place(tx, shelves.get(same[0].printingId)!, rule, ownerId);
    await tx.update(intakeLine).set({ locationId }).where(inArray(intakeLine.id, same.map((l) => l.id)));
  }
}

/** Marks a box full and makes sure the next one exists, or marks it as having room again. */
export async function setBoxFull(db: Db, boxId: number, full: boolean) {
  await db.transaction(async (tx) => {
    const [box] = await tx.select().from(location).where(and(eq(location.id, boxId), isNotNull(location.boxNumber)));
    if (!box?.parentId) throw new Error(`Location ${boxId} is not a numbered box`);
    await tx.select().from(location).where(eq(location.id, box.parentId)).for("update");
    await tx.update(location).set({ full }).where(eq(location.id, boxId));
    if (full) await openBox(tx as Db, box.parentId, { container: containerOf(box.name), sortedBy: box.sortedBy, ownerId: box.ownerId });
  });
}

/** Gives a box, binder or folder its own name; an empty one goes back to e.g. "Folder 1". */
export async function renameBox(db: Db, boxId: number, name: string) {
  await db.transaction(async (tx) => {
    const [box] = await tx.select().from(location).where(and(eq(location.id, boxId), isNotNull(location.boxNumber)));
    if (!box?.parentId) throw new Error(`Location ${boxId} is not a numbered box`);
    await tx.select().from(location).where(eq(location.id, box.parentId)).for("update");
    const same = (a: string) => a.toLowerCase() === name.toLowerCase();
    const label = !name || same(box.name) ? null : name;
    if (label) {
      // Numbered names are how the app names new ones, so taking one would sooner or later give two the same name.
      if (CONTAINERS.some((c) => new RegExp(`^${c} \\d+$`, "i").test(label))) throw new InventoryError(`"${label}" is a name the app uses itself. Choose another.`);
      const others = await tx.select().from(location).where(eq(location.parentId, box.parentId));
      if (others.some((o) => o.id !== boxId && o.label && same(o.label))) throw new InventoryError(`There is already a "${label}" in the same place.`);
    }
    await tx.update(location).set({ label }).where(eq(location.id, boxId));
  });
}

/**
 * Changes how the shop's cards, or one consignor's, are sorted; null goes back to the standard. Batches that are not in
 * stock yet get new places. Cards in stock stay where they physically are.
 */
export async function setRule(db: Db, gameId: string, ownerId: number | null, rule: Rule | null) {
  if (rule) {
    const known = getGame(gameId).sortKeys.map((k) => k.code);
    if (rule.keys.length < 2 || rule.keys.some((k) => !known.includes(k))) throw new InventoryError("Choose at least two things to sort by.");
    if (new Set(rule.keys).size < rule.keys.length) throw new InventoryError("Choose each thing only once.");
  }
  await db.transaction(async (t) => {
    const tx = t as Db;
    // Consignors without their own rule follow the shop's order, so its drafts include theirs.
    const drafts = await tx.select().from(intakeBatch).where(and(eq(intakeBatch.gameId, gameId), eq(intakeBatch.status, "draft"),
      ownerId === null ? undefined : eq(intakeBatch.ownerId, ownerId))).orderBy(asc(intakeBatch.id)).for("update");
    const owners = [...new Set(drafts.map((d) => d.ownerId))];
    const current = async () => {
      const rules = new Map<number | null, string>();
      for (const o of owners) {
        const { keys, container, separate } = await getRule(tx, gameId, o);
        rules.set(o, JSON.stringify([keys, container, separate]));
      }
      return rules;
    };
    const before = await current();
    await tx.delete(storageRule).where(and(eq(storageRule.gameId, gameId), sql`${storageRule.ownerId} is not distinct from ${ownerId}::int`));
    if (rule) await tx.insert(storageRule).values({ gameId, ownerId, ...rule });
    const after = await current();
    for (const d of drafts) {
      if (before.get(d.ownerId) === after.get(d.ownerId)) continue;
      await placeLines(tx, gameId, d.ownerId, await tx.select().from(intakeLine).where(eq(intakeLine.batchId, d.id)));
    }
  });
}

/** A batch in the order its cards go into the boxes: box by box, column by column, then A-Z by the name on the card. */
export async function putAwayList(db: Db, batchId: number) {
  const box = alias(location, "box");
  const rows = await db.select({
    id: intakeLine.id, gameId: intakeBatch.gameId, ownerId: intakeBatch.ownerId, printingId: intakeLine.printingId, quantity: intakeLine.quantity,
    name: card.name, altName: printing.altName, image: printing.imageNormal, set: cardSet.code, setName: cardSet.name, number: printing.collectorNumber,
    finish: intakeLine.finish, condition: intakeLine.condition, language: intakeLine.language,
    locationId: intakeLine.locationId, column: location.name, boxId: box.id, boxName: box.name, boxNumber: box.boxNumber, full: box.full,
  }).from(intakeLine)
    .innerJoin(intakeBatch, eq(intakeBatch.id, intakeLine.batchId))
    .innerJoin(printing, eq(printing.id, intakeLine.printingId))
    .innerJoin(card, eq(card.id, printing.cardId))
    .innerJoin(cardSet, eq(cardSet.id, printing.setId))
    .innerJoin(location, eq(location.id, intakeLine.locationId))
    // No box for lines from before sorted boxes, which staff placed by hand
    .leftJoin(box, and(eq(box.id, location.parentId), isNotNull(box.boxNumber)))
    .where(eq(intakeLine.batchId, batchId));
  if (!rows.length) return [];
  const shelves = await shelvesFor(db, rows[0].gameId, rows[0].ownerId, rows.map((r) => r.printingId));
  const list = rows.map((r) => ({ ...r, shelf: shelves.get(r.printingId)! }));
  // Cards in stock may be in boxes from an older rule. Ranking whole boxes and columns keeps each of them in one piece.
  const first = (key: (l: (typeof list)[number]) => number, of: (s: Shelf) => Rank) => {
    const best = new Map<number, Rank>();
    for (const l of list) {
      const seen = best.get(key(l));
      if (!seen || compareRank(of(l.shelf), seen) < 0) best.set(key(l), of(l.shelf));
    }
    return best;
  };
  const boxKey = (l: (typeof list)[number]) => l.boxId ?? -l.locationId;
  const boxRank = first(boxKey, (s) => s.boxRank), columnRank = first((l) => l.locationId, (s) => s.columnRank);
  return list.sort((a, b) =>
    compareRank(boxRank.get(boxKey(a))!, boxRank.get(boxKey(b))!) || (a.boxNumber ?? 0) - (b.boxNumber ?? 0) || boxKey(a) - boxKey(b)
    || compareRank(columnRank.get(a.locationId)!, columnRank.get(b.locationId)!) || a.locationId - b.locationId
    || compareRank(a.shelf.cardRank, b.shelf.cardRank)
    || (a.altName ?? a.name).localeCompare(b.altName ?? b.name, "en") || a.id - b.id);
}
