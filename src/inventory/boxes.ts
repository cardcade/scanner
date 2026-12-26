import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "@/db";
import { card, cardSet, intakeBatch, intakeLine, location, printing } from "@/db/schema";
import { getGame } from "@/games";
import type { Shelf } from "@/games/types";

/**
 * Sorted boxes: "Magic Rare & Mythic > Box 2 > Blue". The game decides group and column; staff say when a box is full.
 * Changing a group's boxes always locks the group first, so two people cannot open the same box twice.
 */

async function upsert(tx: Db, values: typeof location.$inferInsert): Promise<number> {
  const [row] = await tx.insert(location).values(values).onConflictDoUpdate({
    target: [location.parentId, location.name],
    set: values.boxNumber ? { boxNumber: values.boxNumber } : { name: sql`excluded.name` },
  }).returning({ id: location.id });
  return row.id;
}

/** The first box with room, or a new one after the last. Call with the group locked. */
async function openBox(tx: Db, groupId: number): Promise<number> {
  const boxes = await tx.select().from(location)
    .where(and(eq(location.parentId, groupId), isNotNull(location.boxNumber))).orderBy(asc(location.boxNumber));
  const open = boxes.find((b) => !b.full);
  if (open) return open.id;
  const boxNumber = (boxes.at(-1)?.boxNumber ?? 0) + 1;
  return upsert(tx, { parentId: groupId, name: `Box ${boxNumber}`, boxNumber });
}

/** Where a card goes now. Call inside a transaction. */
export async function place(tx: Db, shelf: Shelf): Promise<number> {
  const groupId = await upsert(tx, { parentId: null, name: shelf.box }); // the update also locks the group
  return upsert(tx, { parentId: await openBox(tx, groupId), name: shelf.column });
}

export async function shelfOf(db: Db, gameId: string, printingId: number): Promise<Shelf> {
  const shelf = (await getGame(gameId).shelves(db, [printingId])).get(printingId);
  if (!shelf) throw new Error(`Printing ${printingId} has no shelf`);
  return shelf;
}

/** Marks a box full and makes sure the next one exists, or marks it as having room again. */
export async function setBoxFull(db: Db, boxId: number, full: boolean) {
  await db.transaction(async (tx) => {
    const [box] = await tx.select().from(location).where(and(eq(location.id, boxId), isNotNull(location.boxNumber)));
    if (!box?.parentId) throw new Error(`Location ${boxId} is not a numbered box`);
    await tx.select().from(location).where(eq(location.id, box.parentId)).for("update");
    await tx.update(location).set({ full }).where(eq(location.id, boxId));
    if (full) await openBox(tx as Db, box.parentId);
  });
}

/** A batch in the order its cards go into the boxes: rarity, box, color, then A-Z by the name on the card. */
export async function putAwayList(db: Db, batchId: number) {
  const box = alias(location, "box");
  const rows = await db.select({
    id: intakeLine.id, gameId: intakeBatch.gameId, printingId: intakeLine.printingId, quantity: intakeLine.quantity,
    name: card.name, altName: printing.altName, image: printing.imageNormal, set: cardSet.code, setName: cardSet.name, number: printing.collectorNumber,
    finish: intakeLine.finish, condition: intakeLine.condition, language: intakeLine.language,
    locationId: intakeLine.locationId, column: location.name, boxId: box.id, boxNumber: box.boxNumber, full: box.full,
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
  const shelves = await getGame(rows[0].gameId).shelves(db, [...new Set(rows.map((r) => r.printingId))]);
  return rows.map((r) => ({ ...r, shelf: shelves.get(r.printingId)! })).sort((a, b) =>
    a.shelf.order[0] - b.shelf.order[0] || (a.boxNumber ?? 0) - (b.boxNumber ?? 0) || a.shelf.order[1] - b.shelf.order[1]
    || (a.altName ?? a.name).localeCompare(b.altName ?? b.name, "en") || a.id - b.id);
}
