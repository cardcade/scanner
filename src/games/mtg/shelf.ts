import { eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import { cardSet, mtgCard, printing } from "@/db/schema";
import type { Traits } from "../types";

const RARITIES = [
  { name: "Rare & Mythic", codes: ["rare", "mythic", "special", "bonus"] },
  { name: "Uncommon", codes: ["uncommon"] },
  { name: "Common", codes: ["common"] },
];
/** The five strips inside a box, in order. */
const COLORS = [["W", "White"], ["U", "Blue"], ["B", "Black"], ["R", "Red"], ["G", "Green"]] as const;
const OTHER = ["Multicolor", "Colorless", "Land"] as const;

type Facts = {
  rarity: string | null; colors: string[]; faces: { colors?: string[] }[] | null; typeLine: string | null;
  set: string; setName: string;
};

export function mtgTraits({ rarity, colors, faces, typeLine, set, setName }: Facts): Traits {
  // An unknown rarity goes with the valuable cards, where it will be noticed.
  const r = Math.max(RARITIES.findIndex((x) => x.codes.includes(rarity ?? "")), 0);
  // Only two-sided cards have colors per face; staff sort by the front.
  const shown = faces?.[0]?.colors ?? colors;
  const land = /\bLand\b/.test(typeLine?.split("//")[0] ?? "");
  const other = shown.length > 1 ? 0 : land ? 2 : 1;
  const one = COLORS.findIndex(([code]) => code === shown[0]);
  return {
    rarity: { name: RARITIES[r].name, order: r },
    // A box has five strips, so cards without exactly one color get boxes of their own.
    color: shown.length === 1 ? { name: COLORS[one][1], order: one }
      : { name: OTHER[other], order: COLORS.length + other, apart: "other colors" },
    set: { name: `${setName} (${set.toUpperCase()})`, order: 0 },
  };
}

export async function loadTraits(db: Db, printingIds: number[]): Promise<Map<number, Traits>> {
  const rows = await db.select({
    id: printing.id, rarity: printing.rarity, colors: mtgCard.colors, faces: mtgCard.faces, typeLine: mtgCard.typeLine,
    set: cardSet.code, setName: cardSet.name,
  }).from(printing).innerJoin(mtgCard, eq(mtgCard.cardId, printing.cardId)).innerJoin(cardSet, eq(cardSet.id, printing.setId))
    .where(inArray(printing.id, printingIds));
  return new Map(rows.map((r) => [r.id, mtgTraits(r)]));
}
