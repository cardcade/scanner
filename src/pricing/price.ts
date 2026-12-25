import type { Condition } from "@/db/schema";

/** Market prices for one finish of a card. */
export type Prices = { nm: string; lp: string | null; mp: string | null; hp: string | null };

/** The market has no price for damaged cards, so those show none. */
export function priceFor(prices: Prices | null | undefined, condition: Condition): number | null {
  if (!prices || condition === "DMG") return null;
  const value = { NM: prices.nm, LP: prices.lp, MP: prices.mp, HP: prices.hp }[condition];
  return value === null ? null : Number(value);
}
export const showPrice = (value: number | null) => (value === null ? "No price" : `$${value.toFixed(2)}`);
