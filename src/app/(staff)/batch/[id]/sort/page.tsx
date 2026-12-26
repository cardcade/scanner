import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { intakeBatch } from "@/db/schema";
import { getGame } from "@/games";
import { putAwayList } from "@/inventory/boxes";
import { listLocations } from "@/inventory/locations";
import { requireStaff } from "@/staff";
import { BoxFull, Commit } from "../entry";

export default async function Sort({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2 ** 31 - 1) notFound();
  const db = getDb();
  const [batch] = await db.select().from(intakeBatch).where(eq(intakeBatch.id, id));
  if (!batch) notFound();
  const [lines, places] = await Promise.all([putAwayList(db, id), listLocations(db)]);
  const game = getGame(batch.gameId);
  const draft = batch.status === "draft";
  const path = new Map(places.map((p) => [p.id, p.path]));
  const boxes = Map.groupBy(lines, (l) => path.get(l.boxId ?? l.locationId)!);

  return (
    <>
      <h1>Sort #{batch.id} {batch.source}</h1>
      <p><Link href={`/batch/${id}`}>Back to the batch</Link></p>
      {!lines.length ? <p className="muted">No cards in this batch yet.</p>
        : draft && <p className="muted">Sort the pile in this order and put it away from the top. When a box has no room left,
          press <b>Box full before this</b> on the first card that does not fit. Do this before putting the batch into stock.</p>}
      {[...boxes].map(([box, cards]) => (
        <section key={box}>
          <h2>{box}{cards[0].full && <small> (full)</small>}</h2>
          <table>
            <thead><tr><th className="num">Qty</th><th>Card</th><th>Column</th><th>Printing</th><th>Finish</th><th>Condition</th><th>Language</th>{draft && <th />}</tr></thead>
            <tbody>{cards.map((l) => (
              <tr key={l.id}>
                <td className="num">{l.quantity}</td><td>{l.altName ? `${l.altName} (${l.name})` : l.name}</td><td>{l.boxId ? l.column : ""}</td>
                <td>{l.set.toUpperCase()} {l.number}</td><td>{game.finishes.find((f) => f.code === l.finish)?.name}</td>
                <td>{l.condition}</td><td>{l.language.toUpperCase()}</td>
                {draft && <td>{l.boxId && <BoxFull batchId={id} lineId={l.id} name={l.altName ?? l.name} box={box} />}</td>}
              </tr>))}</tbody>
          </table>
        </section>))}
      {draft && lines.length > 0 && <Commit batchId={id} count={lines.reduce((s, l) => s + l.quantity, 0)} />}
    </>
  );
}
