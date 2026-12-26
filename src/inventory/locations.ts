import type { Db } from "@/db";
import { location } from "@/db/schema";

export type Place = { id: number; path: string; name: string; label: string | null; boxNumber: number | null; full: boolean };

/** Every location with its full path, e.g. "Magic Rare & Mythic > Box 1 > Blue". */
export async function listLocations(db: Db): Promise<Place[]> {
  const rows = await db.select().from(location);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const path = (id: number): string => {
    const r = byId.get(id)!;
    const name = r.label ?? r.name;
    return r.parentId ? `${path(r.parentId)} > ${name}` : name;
  };
  return rows.map((r) => ({ id: r.id, path: path(r.id), name: r.name, label: r.label, boxNumber: r.boxNumber, full: r.full }))
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
}
