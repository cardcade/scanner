import type { Db } from "@/db";

export type Finish = { code: string; name: string; short: string };

export type SyncOptions = {
  /** Read an already downloaded file instead of the internet. */
  file?: string;
  /** Only refresh these sets (quick; for a new release). */
  sets?: string[];
  log: (message: string) => void;
};

/**
 * The Near Mint prices of one finish of one printing, identified by the catalog's source ID. `price` is what the store
 * sells it for, `buyPrice` what it pays for one (its buylist). Null means the list has none.
 */
export type PriceRow = { sourceId: string; finish: string; price: string | null; buyPrice: string | null };
/**
 * `partial`: the source leaves some cards out, so those keep their last sell price. Buy prices are never kept: an old one
 * could make staff pay too much for a card the store no longer wants.
 */
export type PriceList = { listDate: string; rows: PriceRow[]; partial?: boolean };

/**
 * One thing cards can be sorted by, e.g. the color Blue. `order` sorts the values; equal ones sort by name.
 * `apart`: this value does not fit the usual columns, so those cards get boxes of their own with this label.
 */
export type Trait = { name: string; order: number; apart?: string };
/** A trait for every sort key of the game. */
export type Traits = Record<string, Trait>;

/** Everything the shared inventory code needs to know about a game. */
export type GameModule = {
  id: string;
  name: string;
  /** Starts the name of every box, so it must differ between games. */
  shortName: string;
  finishes: Finish[];
  /** First one is the default. */
  languages: { code: string; name: string }[];
  /** Turns what staff type into the form stored in the catalog. */
  normalizeCollectorNumber(input: string): string;
  /** Refreshes card data. Must be safe to run again at any time. */
  sync(db: Db, options: SyncOptions): Promise<void>;
  /** What staff can sort by. The first two are the standard rule: the first picks the box, the second the column. */
  sortKeys: { code: string; name: string }[];
  /** The sort values of each printing; every ID must get an answer. */
  traits(db: Db, printingIds: number[]): Promise<Map<number, Traits>>;
  /** Where market prices come from, if anywhere. */
  prices?: {
    source: string;
    /** Today's prices; must work from the online app. */
    load(): Promise<PriceList>;
    /** The source's own complete list, from the internet or a downloaded file. */
    fullList(file?: string): Promise<PriceList>;
  };
};
