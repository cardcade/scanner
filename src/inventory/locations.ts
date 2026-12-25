import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import { location } from "@/db/schema";

export type Place = { id: number; path: string };

/** Every location with its full path, e.g. "Backroom > Box A3". */
export async function listLocations(db: Db): Promise<Place[]> {
  const rows = await db.select().from(location);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const path = (id: number): string => {
    const r = byId.get(id)!;
    return r.parentId ? `${path(r.parentId)} > ${r.name}` : r.name;
  };
  return rows.map((r) => ({ id: r.id, path: path(r.id) }))
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
}

/** Creates "Backroom > Box A3" one level at a time, reusing levels that exist. */
export async function addLocation(db: Db, path: string): Promise<number> {
  const names = path.split(">").map((n) => n.trim()).filter(Boolean);
  if (!names.length) throw new Error("Location name is empty");
  return db.transaction(async (tx) => {
    let parentId: number | null = null;
    for (const name of names) {
      const [row]: { id: number }[] = await tx.insert(location).values({ parentId, name })
        .onConflictDoUpdate({ target: [location.parentId, location.name], set: { name: sql`excluded.name` } })
        .returning({ id: location.id });
      parentId = row.id;
    }
    return parentId!;
  });
}
