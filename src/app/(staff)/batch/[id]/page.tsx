import { and, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { card, cardSet, intakeBatch, intakeLine, marketPrice, printing } from "@/db/schema";
import { getGame } from "@/games";
import { listLocations } from "@/inventory/locations";
import { marketPrices } from "@/inventory/search";
import { priceFor, showPrice } from "@/pricing/price";
import { priceStatus } from "@/pricing/update";
import { requireStaff } from "@/staff";
import { Commit, Entry, RemoveLine } from "./entry";

export default async function Batch({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2 ** 31 - 1) notFound();
  const db = getDb();
  const [batch] = await db.select().from(intakeBatch).where(eq(intakeBatch.id, id));
  if (!batch) notFound();
  const [lines, places, pricesFrom] = await Promise.all([
    db.select({
      id: intakeLine.id, name: card.name, altName: printing.altName, set: cardSet.code, number: printing.collectorNumber,
      finish: intakeLine.finish, condition: intakeLine.condition, language: intakeLine.language,
      quantity: intakeLine.quantity, locationId: intakeLine.locationId, prices: marketPrices,
    }).from(intakeLine)
      .innerJoin(printing, eq(printing.id, intakeLine.printingId))
      .innerJoin(card, eq(card.id, printing.cardId))
      .innerJoin(cardSet, eq(cardSet.id, printing.setId))
      .leftJoin(marketPrice, and(eq(marketPrice.printingId, intakeLine.printingId), eq(marketPrice.finish, intakeLine.finish)))
      .where(eq(intakeLine.batchId, id)).orderBy(desc(intakeLine.id)),
    listLocations(db),
    priceStatus(db, batch.gameId),
  ]);
  const game = getGame(batch.gameId);
  const draft = batch.status === "draft";
  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const value = lines.reduce((s, l) => s + l.quantity * (priceFor(l.prices, l.condition) ?? 0), 0);
  // Carry on where this batch left off; otherwise start at an actual box, not the room it is in.
  const startAt = lines[0]?.locationId ?? (places.find((p) => !places.some((o) => o.path.startsWith(`${p.path} > `))) ?? places[0])?.id;
  const path = new Map(places.map((p) => [p.id, p.path]));

  return (
    <>
      <h1>#{batch.id} {batch.source}</h1>
      <p className="muted">{game.name} · {count} cards · ${value.toFixed(2)} market value
        {!draft && ` · in stock${batch.totalCost ? `, paid $${batch.totalCost}` : ""}`} · {pricesFrom}</p>
      {draft && places.length > 0 && <p><Link className="button" href={`/batch/${id}/scan`}>Scan with camera</Link></p>}
      {draft && (places.length
        ? <Entry batchId={id} gameId={game.id} finishes={game.finishes} languages={game.languages} places={places} startAt={startAt} />
        : <p className="error">Add a location first, so the app knows where the cards go. <a href="/locations">Add location</a></p>)}
      {lines.length > 0 && (
        <table>
          <thead><tr><th className="num">Qty</th><th>Card</th><th>Printing</th><th>Finish</th><th>Condition</th><th>Language</th><th>Location</th><th className="num">Market each</th>{draft && <th />}</tr></thead>
          <tbody>{lines.map((l) => (
            <tr key={l.id}>
              <td className="num">{l.quantity}</td><td>{l.altName ? `${l.altName} (${l.name})` : l.name}</td>
              <td>{l.set.toUpperCase()} {l.number}</td><td>{game.finishes.find((f) => f.code === l.finish)?.name}</td>
              <td>{l.condition}</td><td>{l.language.toUpperCase()}</td><td>{path.get(l.locationId)}</td>
              <td className="num">{showPrice(priceFor(l.prices, l.condition))}</td>
              {draft && <td><RemoveLine batchId={id} lineId={l.id} name={l.name} /></td>}
            </tr>))}</tbody>
        </table>)}
      {draft && lines.length > 0 && <Commit batchId={id} count={count} />}
    </>
  );
}
