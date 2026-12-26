import type { Db } from "@/db";
import { location } from "@/db/schema";

export type Place = { id: number; path: string; boxNumber: number | null; full: boolean };

/** Every location with its full path, e.g. "Magic Rare & Mythic > Box 1 > Blue". */
export async function listLocations(db: Db): Promise<Place[]> {
  const rows = await db.select().from(location);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const path = (id: number): string => {
    const r = byId.get(id)!;
    return r.parentId ? `${path(r.parentId)} > ${r.name}` : r.name;
  };
  return rows.map((r) => ({ id: r.id, path: path(r.id), boxNumber: r.boxNumber, full: r.full }))
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
}
