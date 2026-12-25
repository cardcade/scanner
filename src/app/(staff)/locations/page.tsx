import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { stockLevel } from "@/db/schema";
import { listLocations } from "@/inventory/locations";
import { requireStaff } from "@/staff";
import { addLocation } from "../actions";

export default async function Locations() {
  await requireStaff();
  const db = getDb();
  const [places, counts] = await Promise.all([
    listLocations(db),
    db.select({ id: stockLevel.locationId, n: sql<number>`sum(${stockLevel.quantity})::int` }).from(stockLevel).groupBy(stockLevel.locationId),
  ]);
  const count = new Map(counts.map((c) => [c.id, c.n]));
  return (
    <>
      <h1>Locations</h1>
      <form action={addLocation} className="row">
        <label className="grow">New location<input name="path" placeholder="Backroom > Box A3 > Row 2" required maxLength={300} /></label>
        <button>Add</button>
      </form>
      <p className="muted">Use &gt; between levels. Missing levels are created for you.</p>
      <table>
        <thead><tr><th>Location</th><th className="num">Cards here</th></tr></thead>
        <tbody>{places.map((p) => <tr key={p.id}><td>{p.path}</td><td className="num">{count.get(p.id) ?? 0}</td></tr>)}</tbody>
      </table>
    </>
  );
}
