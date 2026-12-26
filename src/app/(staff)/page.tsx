import { desc, eq, ne, sql } from "drizzle-orm";
import Link from "next/link";
import { getDb } from "@/db";
import { intakeBatch, owner, user } from "@/db/schema";
import { games } from "@/games";
import { requireStaff } from "@/staff";
import { listOwners } from "@/inventory/owners";
import { createBatch } from "./actions";
import { DeleteBatch } from "./delete-batch";

export default async function Batches() {
  await requireStaff();
  const db = getDb();
  const [owners, batches] = await Promise.all([listOwners(db), db.select({
    id: intakeBatch.id, source: intakeBatch.source, status: intakeBatch.status, createdAt: intakeBatch.createdAt,
    gameId: intakeBatch.gameId, by: user.name, owner: owner.name,
    cards: sql<number>`coalesce((select sum(l.quantity) from intake_line l where l.batch_id = ${intakeBatch.id}), 0)::int`,
  }).from(intakeBatch).innerJoin(user, eq(user.id, intakeBatch.createdBy)).leftJoin(owner, eq(owner.id, intakeBatch.ownerId))
    .where(ne(intakeBatch.status, "deleted"))
    .orderBy(desc(eq(intakeBatch.status, "draft")), desc(intakeBatch.id)).limit(50)]);

  return (
    <>
      <h1>Add cards</h1>
      <form action={createBatch} className="row entry">
        <label>Game<select name="gameId">{Object.values(games).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
        <label>Whose cards?<select name="ownerId"><option value="">The shop&apos;s</option>{owners.map((o) => <option key={o.id} value={o.id}>{o.name} (consignment)</option>)}</select></label>
        <label>Where are these from?<input name="source" placeholder="Walk-in trade, opened box..." required maxLength={200} /></label>
        <button className="primary">Start batch</button>
      </form>
      {batches.length === 0 ? <p className="muted">No batches yet. A batch is one pile of cards you enter together.</p> : (
        <table>
          <thead><tr><th>Batch</th><th>Owner</th><th>Game</th><th>Status</th><th className="num">Cards</th><th>Started by</th><th>Date</th><th /></tr></thead>
          <tbody>{batches.map((b) => (
            <tr key={b.id}>
              <td><Link href={`/batch/${b.id}`}>#{b.id} {b.source}</Link></td><td>{b.owner ?? "Shop"}</td><td>{games[b.gameId]?.name}</td>
              <td><span className="tag" data-on={b.status === "draft"}>{b.status === "draft" ? "In progress" : "In stock"}</span></td><td className="num" data-label="Cards">{b.cards}</td><td data-label="By">{b.by}</td>
              <td>{b.createdAt.toISOString().slice(0, 10)}</td>
              <td><DeleteBatch batchId={b.id} name={b.source} count={b.cards} inStock={b.status === "committed"} /></td>
            </tr>))}</tbody>
        </table>)}
    </>
  );
}
