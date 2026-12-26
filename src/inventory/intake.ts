import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db";
import {
  cardSet, type Condition, intakeBatch, intakeLine, marketPrice, printing, sku, stockLevel, stockMovement,
} from "@/db/schema";
import { getGame } from "@/games";
import { place, placeLines, putAwayList, setBoxFull } from "./boxes";
import { InventoryError } from "./error";
import { getRule, shelvesFor } from "./rules";

export type NewLine = {
  batchId: number; printingId: number; finish: string; condition: Condition;
  language: string; quantity: number;
};

/** Locks the batch so nobody can add to it while it is being committed. */
async function lockDraft(tx: Db, batchId: number, mode: "share" | "update") {
  const [batch] = await tx.select().from(intakeBatch).where(eq(intakeBatch.id, batchId)).for(mode);
  if (!batch) throw new InventoryError("This batch no longer exists.");
  if (batch.status === "deleted") throw new InventoryError("This batch was deleted.");
  if (batch.status !== "draft") throw new InventoryError("This batch is already committed.");
  return batch;
}

async function checkGame(tx: Db, printingId: number, gameId: string) {
  const [p] = await tx.select({ gameId: printing.gameId }).from(printing).where(eq(printing.id, printingId));
  if (p?.gameId !== gameId) throw new InventoryError("That card does not belong to this batch's game.");
}
function checkLanguage(gameId: string, language: string) {
  if (!getGame(gameId).languages.some((l) => l.code === language)) throw new InventoryError("Unknown language.");
}

export async function createBatch(db: Db, staffId: string, input: { gameId: string; source: string; ownerId?: number | null }) {
  getGame(input.gameId);
  const [row] = await db.insert(intakeBatch).values({ ...input, createdBy: staffId }).returning({ id: intakeBatch.id });
  return row.id;
}

/** Adds cards to a draft. Their place in the sorted boxes is worked out here, not chosen by staff. */
export async function addLine(db: Db, staffId: string, line: NewLine) {
  return db.transaction(async (tx) => {
    const batch = await lockDraft(tx as Db, line.batchId, "share");
    await checkGame(tx as Db, line.printingId, batch.gameId);
    checkLanguage(batch.gameId, line.language);
    const shelf = (await shelvesFor(tx as Db, batch.gameId, batch.ownerId, [line.printingId])).get(line.printingId)!;
    const locationId = await place(tx as Db, shelf, await getRule(tx as Db, batch.gameId, batch.ownerId), batch.ownerId);
    const [row] = await tx.insert(intakeLine).values({ ...line, locationId, createdBy: staffId }).returning({ id: intakeLine.id });
    return row.id;
  });
}

export type LineChange = Partial<Pick<NewLine, "printingId" | "finish" | "condition" | "language" | "quantity">>;

/** Corrects a line in a draft, e.g. when the scanner picked the wrong version. */
export async function updateLine(db: Db, batchId: number, lineId: number, change: LineChange) {
  await db.transaction(async (tx) => {
    const batch = await lockDraft(tx as Db, batchId, "share");
    if (change.printingId !== undefined) await checkGame(tx as Db, change.printingId, batch.gameId);
    if (change.language !== undefined) checkLanguage(batch.gameId, change.language);
    const mine = and(eq(intakeLine.id, lineId), eq(intakeLine.batchId, batchId));
    const [line] = await tx.select().from(intakeLine).where(mine).for("update");
    if (!line) throw new InventoryError("That line was already removed.");
    let locationId = line.locationId;
    if (change.printingId !== undefined && change.printingId !== line.printingId) {
      const shelves = await shelvesFor(tx as Db, batch.gameId, batch.ownerId, [line.printingId, change.printingId]);
      const [before, now] = [shelves.get(line.printingId)!, shelves.get(change.printingId)!];
      // Another version that belongs in the same place stays there, even if that box has filled up since.
      if (before.group !== now.group || before.column !== now.column)
        locationId = await place(tx as Db, now, await getRule(tx as Db, batch.gameId, batch.ownerId), batch.ownerId);
    }
    await tx.update(intakeLine).set({ ...change, locationId }).where(mine);
  });
}

export async function removeLine(db: Db, batchId: number, lineId: number) {
  await db.transaction(async (tx) => {
    await lockDraft(tx as Db, batchId, "share");
    await tx.delete(intakeLine).where(and(eq(intakeLine.id, lineId), eq(intakeLine.batchId, batchId)));
  });
}

/**
 * The box filled up while putting a batch away: this line and the ones after it that were meant for that box go to the
 * next box. Lines before it are already inside and stay.
 */
export async function boxFullAt(db: Db, batchId: number, lineId: number) {
  await db.transaction(async (tx) => {
    const batch = await lockDraft(tx as Db, batchId, "update");
    const list = await putAwayList(tx as Db, batchId);
    const from = list.findIndex((l) => l.id === lineId);
    if (from < 0) throw new InventoryError("That line was already removed.");
    const { boxId } = list[from];
    if (!boxId) throw new InventoryError("That card is not in a numbered box.");
    await setBoxFull(tx as Db, boxId, true);
    await placeLines(tx as Db, batch.gameId, batch.ownerId, list.slice(from).filter((l) => l.boxId === boxId));
  });
}

/** Splits what was paid across the cards by market value; cards without a price count as $0.05. */
export function allocateCost(total: number, lines: { quantity: number; market: number | null }[]): number[] {
  const weights = lines.map((l) => Math.max(l.market ?? 0, 0.05));
  const sum = lines.reduce((s, l, i) => s + weights[i] * l.quantity, 0);
  return weights.map((w) => (total * w) / sum);
}

export const skuCode = (gameId: string, set: string, number: string, finish: string, condition: string, language: string) =>
  [gameId, set, number, finish, condition, language].join("-").toUpperCase();

/** Turns a draft into real stock, all or nothing. */
export async function commitBatch(db: Db, staffId: string, batchId: number, totalCost: number | null) {
  await db.transaction(async (tx) => {
    const batch = await lockDraft(tx as Db, batchId, "update");
    if (batch.ownerId !== null && totalCost !== null) throw new InventoryError("Consigned cards are not bought, so they have no cost.");
    const lines = await tx.select({
      line: intakeLine, number: printing.collectorNumber, set: cardSet.code,
      price: marketPrice.price,
    }).from(intakeLine)
      .leftJoin(marketPrice, and(eq(marketPrice.printingId, intakeLine.printingId), eq(marketPrice.finish, intakeLine.finish)))
      .innerJoin(printing, eq(printing.id, intakeLine.printingId))
      .innerJoin(cardSet, eq(cardSet.id, printing.setId))
      .where(eq(intakeLine.batchId, batchId));
    if (!lines.length) throw new InventoryError("Add at least one card before committing.");

    const finishes = new Map(getGame(batch.gameId).finishes.map((f) => [f.code, f.short]));
    const key = (l: { printingId: number; finish: string; condition: string; language: string }) =>
      `${l.printingId}|${l.finish}|${l.condition}|${l.language}`;
    // Sorted so two simultaneous commits take locks in the same order.
    const wanted = [...new Map(lines.map(({ line, set, number }) => [key(line), {
      code: skuCode(batch.gameId, set, number, finishes.get(line.finish) ?? line.finish, line.condition, line.language),
      printingId: line.printingId, finish: line.finish, condition: line.condition, language: line.language,
    }])).values()].sort((a, b) => key(a).localeCompare(key(b)));
    const ids = new Map<string, number>();
    for (let i = 0; i < wanted.length; i += 1000) {
      // The no-op update makes existing SKUs come back from RETURNING too.
      for (const s of await tx.insert(sku).values(wanted.slice(i, i + 1000))
        .onConflictDoUpdate({ target: [sku.printingId, sku.finish, sku.condition, sku.language], set: { finish: sql`excluded.finish` } })
        .returning()) ids.set(key(s), s.id);
    }

    const costs = totalCost == null ? null
      : allocateCost(totalCost, lines.map(({ line, price }) => ({ quantity: line.quantity, market: price === null ? null : Number(price) })));
    const moves = lines.map(({ line }, i) => ({
      skuId: ids.get(key(line))!, locationId: line.locationId, delta: line.quantity, reason: "intake" as const,
      batchId, unitCost: costs ? costs[i].toFixed(4) : null, staffId,
    })).sort((a, b) => a.skuId - b.skuId || a.locationId - b.locationId);
    for (let i = 0; i < moves.length; i += 1000) await tx.insert(stockMovement).values(moves.slice(i, i + 1000));

    await tx.update(intakeBatch).set({
      status: "committed", committedBy: staffId, committedAt: new Date(), totalCost: totalCost?.toFixed(2) ?? null,
    }).where(eq(intakeBatch.id, batchId));
  });
}

/**
 * Hides a batch. If it was in stock, its cards are taken out again with corrections, because the stock log is permanent.
 * All or nothing: refused once any of the cards have left stock.
 */
export async function deleteBatch(db: Db, staffId: string, batchId: number) {
  await db.transaction(async (tx) => {
    const [batch] = await tx.select().from(intakeBatch).where(eq(intakeBatch.id, batchId)).for("update");
    if (!batch || batch.status === "deleted") throw new InventoryError("This batch was already deleted.");
    if (batch.status === "committed") {
      const moves = await tx.select().from(stockMovement)
        .where(and(eq(stockMovement.batchId, batchId), eq(stockMovement.reason, "intake")))
        .orderBy(asc(stockMovement.skuId), asc(stockMovement.locationId), asc(stockMovement.id));
      const key = (m: { skuId: number; locationId: number }) => `${m.skuId}|${m.locationId}`;
      const left = new Map((await tx.select().from(stockLevel).where(inArray(stockLevel.skuId, [...new Set(moves.map((m) => m.skuId))]))
        .orderBy(asc(stockLevel.skuId), asc(stockLevel.locationId)).for("update")).map((s) => [key(s), s.quantity]));
      for (const m of moves) {
        left.set(key(m), (left.get(key(m)) ?? 0) - m.delta);
        if (left.get(key(m))! < 0) {
          const [{ code }] = await tx.select({ code: sku.code }).from(sku).where(eq(sku.id, m.skuId));
          throw new InventoryError(`Some cards from this batch have already left stock (${code}), so it can't be deleted.`);
        }
      }
      const undo = moves.map((m) => ({
        skuId: m.skuId, locationId: m.locationId, delta: -m.delta, reason: "correction" as const,
        batchId, unitCost: m.unitCost, note: `Batch ${batchId} deleted`, staffId,
      }));
      for (let i = 0; i < undo.length; i += 1000) await tx.insert(stockMovement).values(undo.slice(i, i + 1000));
    }
    await tx.update(intakeBatch).set({ status: "deleted", deletedBy: staffId, deletedAt: new Date() }).where(eq(intakeBatch.id, batchId));
  });
}
