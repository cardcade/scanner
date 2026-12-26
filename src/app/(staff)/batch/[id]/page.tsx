import { and, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { card, cardSet, intakeBatch, intakeLine, marketPrice, owner, printing } from "@/db/schema";
import { getGame } from "@/games";
import { listLocations } from "@/inventory/locations";
import { showPrice } from "@/pricing/price";
import { priceStatus } from "@/pricing/update";
import { requireStaff } from "@/staff";
import { DeleteBatch } from "../../delete-batch";
import { Commit, Entry, RemoveLine } from "./entry";

export default async function Batch({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2 ** 31 - 1) notFound();
  const db = getDb();
  const [batch] = await db.select().from(intakeBatch).where(eq(intakeBatch.id, id));
  if (!batch || batch.status === "deleted") notFound();
  const [lines, places, pricesFrom, [who]] = await Promise.all([
    db.select({
      id: intakeLine.id, name: card.name, altName: printing.altName, set: cardSet.code, number: printing.collectorNumber,
      finish: intakeLine.finish, condition: intakeLine.condition, language: intakeLine.language,
      quantity: intakeLine.quantity, locationId: intakeLine.locationId, price: marketPrice.price, buyPrice: marketPrice.buyPrice,
    }).from(intakeLine)
      .innerJoin(printing, eq(printing.id, intakeLine.printingId))
      .innerJoin(card, eq(card.id, printing.cardId))
      .innerJoin(cardSet, eq(cardSet.id, printing.setId))
      .leftJoin(marketPrice, and(eq(marketPrice.printingId, intakeLine.printingId), eq(marketPrice.finish, intakeLine.finish)))
      .where(eq(intakeLine.batchId, id)).orderBy(desc(intakeLine.id)),
    listLocations(db),
    priceStatus(db, batch.gameId),
    batch.ownerId === null ? [] : db.select().from(owner).where(eq(owner.id, batch.ownerId)),
  ]);
  const game = getGame(batch.gameId);
  const draft = batch.status === "draft";
  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const buyValue = lines.reduce((s, l) => s + l.quantity * Number(l.buyPrice ?? 0), 0);
  const value = lines.reduce((s, l) => s + l.quantity * Number(l.price ?? 0), 0);
  const path = new Map(places.map((p) => [p.id, p.path]));

  return (
    <>
      <h1>#{batch.id} {batch.source}</h1>
      <p className="muted">{who && <><b>Consignment for {who.name}</b> · </>}{game.name} · {count} cards · sells for ${value.toFixed(2)} · buylist ${buyValue.toFixed(2)}
        {!draft && ` · in stock${batch.totalCost ? `, paid $${batch.totalCost}` : ""}`} · {pricesFrom}</p>
      <p className="row">
        {draft && <Link className="button" href={`/batch/${id}/scan`}>Scan with camera</Link>}
        {lines.length > 0 && <Link className="button" href={`/batch/${id}/sort`}>Sort into boxes</Link>}
      </p>
      {draft && <Entry batchId={id} gameId={game.id} finishes={game.finishes} languages={game.languages} />}
      {lines.length > 0 && (
        <table>
          <thead><tr><th className="num">Qty</th><th>Card</th><th>Printing</th><th>Finish</th><th>Condition</th><th>Language</th><th>Location</th><th className="num">Sell each</th><th className="num">Buylist each</th>{draft && <th />}</tr></thead>
          <tbody>{lines.map((l) => (
            <tr key={l.id}>
              <td className="num" data-label="Qty">{l.quantity}</td><td>{l.altName ? `${l.altName} (${l.name})` : l.name}</td>
              <td>{l.set.toUpperCase()} {l.number}</td><td>{game.finishes.find((f) => f.code === l.finish)?.name}</td>
              <td>{l.condition}</td><td>{l.language.toUpperCase()}</td><td className="where">{path.get(l.locationId)}</td>
              <td className="num" data-label="Sell">{showPrice(l.price)}</td><td className="num" data-label="Buylist">{showPrice(l.buyPrice)}</td>
              {draft && <td><RemoveLine batchId={id} lineId={l.id} name={l.name} /></td>}
            </tr>))}</tbody>
        </table>)}
      {draft && lines.length > 0 && <Commit batchId={id} count={count} consigned={batch.ownerId !== null} />}
      <DeleteBatch batchId={id} name={batch.source} count={count} inStock={!draft} />
    </>
  );
}
