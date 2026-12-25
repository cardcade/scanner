import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import {
  cardSet, type Condition, intakeBatch, intakeLine, marketPrice, printing, sku, stockMovement,
} from "@/db/schema";
import { getGame } from "@/games";
import { priceFor } from "@/pricing/price";

/** Shown to staff as-is; anything else is treated as a bug. */
export class InventoryError extends Error {}

export type NewLine = {
  batchId: number; printingId: number; finish: string; condition: Condition;
  language: string; quantity: number; locationId: number;
};

/** Locks the batch so nobody can add to it while it is being committed. */
async function lockDraft(tx: Db, batchId: number, mode: "share" | "update") {
  const [batch] = await tx.select().from(intakeBatch).where(eq(intakeBatch.id, batchId)).for(mode);
  if (!batch) throw new InventoryError("This batch no longer exists.");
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

export async function createBatch(db: Db, staffId: string, input: { gameId: string; source: string }) {
  getGame(input.gameId);
  const [row] = await db.insert(intakeBatch).values({ ...input, createdBy: staffId }).returning({ id: intakeBatch.id });
  return row.id;
}

export async function addLine(db: Db, staffId: string, line: NewLine) {
  return db.transaction(async (tx) => {
    const batch = await lockDraft(tx as Db, line.batchId, "share");
    await checkGame(tx as Db, line.printingId, batch.gameId);
    checkLanguage(batch.gameId, line.language);
    const [row] = await tx.insert(intakeLine).values({ ...line, createdBy: staffId }).returning({ id: intakeLine.id });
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
    const done = await tx.update(intakeLine).set(change)
      .where(and(eq(intakeLine.id, lineId), eq(intakeLine.batchId, batchId))).returning({ id: intakeLine.id });
    if (!done.length) throw new InventoryError("That line was already removed.");
  });
}

export async function removeLine(db: Db, batchId: number, lineId: number) {
  await db.transaction(async (tx) => {
    await lockDraft(tx as Db, batchId, "share");
    await tx.delete(intakeLine).where(and(eq(intakeLine.id, lineId), eq(intakeLine.batchId, batchId)));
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
    const lines = await tx.select({
      line: intakeLine, number: printing.collectorNumber, set: cardSet.code,
      prices: { nm: marketPrice.nm, lp: marketPrice.lp, mp: marketPrice.mp, hp: marketPrice.hp },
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
      : allocateCost(totalCost, lines.map(({ line, prices }) => ({
        quantity: line.quantity,
        // Damaged cards have no market price; the lowest grade is the closest guide to their share.
        market: priceFor(prices, line.condition === "DMG" ? "HP" : line.condition),
      })));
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
