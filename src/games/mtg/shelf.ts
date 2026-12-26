import { eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import { mtgCard, printing } from "@/db/schema";
import type { Shelf } from "../types";

const RARITIES = [
  { name: "Magic Rare & Mythic", codes: ["rare", "mythic", "special", "bonus"] },
  { name: "Magic Uncommon", codes: ["uncommon"] },
  { name: "Magic Common", codes: ["common"] },
];
/** The five strips inside a box, in order. */
const COLORS = [["W", "White"], ["U", "Blue"], ["B", "Black"], ["R", "Red"], ["G", "Green"]] as const;
const OTHER = ["Multicolor", "Colorless", "Land"] as const;

type Facts = { rarity: string | null; colors: string[]; faces: { colors?: string[] }[] | null; typeLine: string | null };

/** Rarity picks the box, color picks the strip. Cards without exactly one color have boxes of their own. */
export function mtgShelf({ rarity, colors, faces, typeLine }: Facts): Shelf {
  // An unknown rarity goes with the valuable cards, where it will be noticed.
  const r = Math.max(RARITIES.findIndex((x) => x.codes.includes(rarity ?? "")), 0);
  // Only two-sided cards have colors per face; staff sort by the front.
  const shown = faces?.[0]?.colors ?? colors;
  if (shown.length === 1) {
    const c = COLORS.findIndex(([code]) => code === shown[0]);
    return { box: RARITIES[r].name, column: COLORS[c][1], order: [r * 2, c] };
  }
  const land = /\bLand\b/.test(typeLine?.split("//")[0] ?? "");
  const c = shown.length > 1 ? 0 : land ? 2 : 1;
  return { box: `${RARITIES[r].name}, other colors`, column: OTHER[c], order: [r * 2 + 1, c] };
}

export async function mtgShelves(db: Db, printingIds: number[]): Promise<Map<number, Shelf>> {
  const rows = await db.select({
    id: printing.id, rarity: printing.rarity, colors: mtgCard.colors, faces: mtgCard.faces, typeLine: mtgCard.typeLine,
  }).from(printing).innerJoin(mtgCard, eq(mtgCard.cardId, printing.cardId)).where(inArray(printing.id, printingIds));
  return new Map(rows.map((r) => [r.id, mtgShelf(r)]));
}
