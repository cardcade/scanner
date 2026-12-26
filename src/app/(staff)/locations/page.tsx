import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { stockLevel } from "@/db/schema";
import { listLocations } from "@/inventory/locations";
import { requireStaff } from "@/staff";
import { setBoxFull } from "../actions";

export default async function Locations() {
  await requireStaff();
  const db = getDb();
  const [places, counts] = await Promise.all([
    listLocations(db),
    db.select({ id: stockLevel.locationId, n: sql<number>`sum(${stockLevel.quantity})::int` }).from(stockLevel).groupBy(stockLevel.locationId),
  ]);
  const own = new Map(counts.map((c) => [c.id, c.n]));
  // A box holds what is in its columns.
  const count = (path: string) => places.filter((p) => p.path === path || p.path.startsWith(`${path} > `)).reduce((s, p) => s + (own.get(p.id) ?? 0), 0);
  return (
    <>
      <h1>Locations</h1>
      <p className="muted">Boxes are created by themselves as cards are added: one row of boxes per rarity, one column per color.
        Marking a box full opens the next one. If it filled up while putting away a batch, use the batch&apos;s <b>Sort into boxes</b> page
        instead, so the remaining cards move along.</p>
      {places.length === 0 ? <p className="muted">No boxes yet. Add cards to a batch first.</p> : (
        <table>
          <thead><tr><th className="num">Cards here</th><th>Location</th><th /></tr></thead>
          <tbody>{places.map((p) => (
            <tr key={p.id}>
              <td className="num">{count(p.path)}</td><td>{p.path}{p.full && " (full)"}</td>
              <td>{p.boxNumber !== null && <form action={setBoxFull.bind(null, p.id, !p.full)}><button className="quiet">{p.full ? "Has room again" : "Mark full"}</button></form>}</td>
            </tr>))}</tbody>
        </table>)}
    </>
  );
}
