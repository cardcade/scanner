import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { intakeBatch } from "@/db/schema";
import { getGame } from "@/games";
import { containerOf, putAwayList } from "@/inventory/boxes";
import { listLocations } from "@/inventory/locations";
import { requireStaff } from "@/staff";
import { Steps } from "./steps";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ card?: string | string[] }> };

export default async function Sort({ params, searchParams }: Props) {
  await requireStaff();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2 ** 31 - 1) notFound();
  const db = getDb();
  const [batch] = await db.select().from(intakeBatch).where(eq(intakeBatch.id, id));
  if (!batch || batch.status === "deleted") notFound();
  const [lines, places] = await Promise.all([putAwayList(db, id), listLocations(db)]);
  const game = getGame(batch.gameId);
  const draft = batch.status === "draft";
  const path = new Map(places.map((p) => [p.id, p.path]));
  const title = (l: (typeof lines)[number]) => (l.altName ? `${l.altName} (${l.name})` : l.name);
  const finish = (code: string) => game.finishes.find((f) => f.code === code)?.name ?? code;
  const boxes = Map.groupBy(lines, (l) => path.get(l.boxId ?? l.locationId)!);

  return (
    <>
      <h1>Sort #{batch.id} {batch.source}</h1>
      <p><Link href={`/batch/${id}`}>Back to the batch</Link></p>
      {!lines.length ? <p className="muted">No cards in this batch yet.</p>
        : <>
          {draft && <p className="muted">Put the cards away one by one. If a card no longer fits, say that the box is full: it
            and the cards after it go to the next one.</p>}
          <Steps batchId={id} draft={draft} consigned={batch.ownerId !== null} startAt={Number((await searchParams).card) || lines[0].id} steps={lines.map((l) => ({
            id: l.id, quantity: l.quantity, title: title(l), image: l.image,
            printing: `${l.setName} · ${l.set.toUpperCase()} ${l.number}`,
            details: `${finish(l.finish)} · ${l.condition} · ${game.languages.find((x) => x.code === l.language)?.name}`,
            box: path.get(l.boxId ?? l.locationId)!, container: l.boxName && containerOf(l.boxName),
            column: l.boxName && `${l.column} ${containerOf(l.boxName) === "Box" ? "column" : "section"}`,
          }))} />
          <details><summary>Show the whole list</summary>
            {[...boxes].map(([box, cards]) => (
              <section key={box}>
                <h2>{box}{cards[0].full && <small> (full)</small>}</h2>
                <table>
                  <thead><tr><th className="num">Qty</th><th>Card</th><th>Column or section</th><th>Printing</th><th>Finish</th><th>Condition</th><th>Language</th></tr></thead>
                  <tbody>{cards.map((l) => (
                    <tr key={l.id}>
                      <td className="num" data-label="Qty">{l.quantity}</td><td>{title(l)}</td><td className="where">{l.boxId ? l.column : ""}</td>
                      <td>{l.set.toUpperCase()} {l.number}</td><td>{finish(l.finish)}</td>
                      <td>{l.condition}</td><td>{l.language.toUpperCase()}</td>
                    </tr>))}</tbody>
                </table>
              </section>))}
          </details>
        </>}
    </>
  );
}
