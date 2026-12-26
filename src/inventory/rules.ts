import { and, eq, isNull, or } from "drizzle-orm";
import type { Db } from "@/db";
import { storageRule } from "@/db/schema";
import { getGame } from "@/games";
import type { GameModule, Trait, Traits } from "@/games/types";
import type { Container } from "./containers";

/** `keys`: most important first. `separate`: each value of the first key has its own boxes. */
export type Rule = { keys: string[]; container: Container; separate: boolean };
export type Rank = (number | string)[];
/** Where a card belongs under a rule. The ranks sort boxes, then columns, then cards inside a column. */
export type Shelf = { group: string; column: string; boxRank: Rank; columnRank: Rank; cardRank: Rank };

/** The rule in use. A consignor without a rule of their own keeps one folder, sorted in the shop's order. */
export async function getRule(db: Db, gameId: string, ownerId: number | null): Promise<Rule & { custom: boolean }> {
  const rows = await db.select().from(storageRule).where(and(eq(storageRule.gameId, gameId),
    ownerId === null ? isNull(storageRule.ownerId) : or(isNull(storageRule.ownerId), eq(storageRule.ownerId, ownerId))));
  const saved = (id: number | null) => {
    const r = rows.find((x) => x.ownerId === id);
    return r && { keys: r.keys, container: r.container, separate: r.separate, custom: true };
  };
  const shop = saved(null) ?? { keys: getGame(gameId).sortKeys.slice(0, 2).map((k) => k.code), container: "Box" as const, separate: true, custom: false };
  if (ownerId === null) return shop;
  return saved(ownerId) ?? { keys: shop.keys, container: "Folder", separate: false, custom: false };
}

const rank = (t: Trait): Rank => [t.order, t.name];

export function shelfFor(game: GameModule, traits: Traits, rule: Rule): Shelf {
  const [first, second, ...rest] = rule.keys.map((k) => traits[k]);
  const cardRank = rest.flatMap(rank);
  if (!rule.separate)
    return { group: game.shortName, column: `${first.name}, ${second.name}`, boxRank: [], columnRank: [...rank(first), ...rank(second)], cardRank };
  return {
    group: `${game.shortName} ${first.name}${second.apart ? `, ${second.apart}` : ""}`, column: second.name,
    boxRank: [...rank(first), second.apart ? 1 : 0], columnRank: rank(second), cardRank,
  };
}

export async function shelvesFor(db: Db, gameId: string, ownerId: number | null, printingIds: number[]): Promise<Map<number, Shelf>> {
  const game = getGame(gameId);
  const [rule, traits] = [await getRule(db, gameId, ownerId), await game.traits(db, [...new Set(printingIds)])];
  return new Map([...traits].map(([id, t]) => [id, shelfFor(game, t, rule)]));
}

export function compareRank(a: Rank, b: Rank): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const [x, y] = [a[i], b[i]];
    const d = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en");
    if (d) return d;
  }
  return a.length - b.length;
}
