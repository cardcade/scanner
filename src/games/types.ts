import type { Db } from "@/db";

export type Finish = { code: string; name: string; short: string };

export type SyncOptions = {
  /** Read an already downloaded file instead of the internet. */
  file?: string;
  /** Only refresh these sets (quick; for a new release). */
  sets?: string[];
  log: (message: string) => void;
};

/** The Near Mint price of one finish of one printing, identified by the catalog's source ID. */
export type PriceRow = { sourceId: string; finish: string; price: string };
/** `partial`: the source leaves some cards out, so those keep their last price instead of losing it. */
export type PriceList = { listDate: string; rows: PriceRow[]; partial?: boolean };

/**
 * Where a card is kept. `box` is a row of numbered boxes ("Magic Rare & Mythic") and must differ between games;
 * `column` is the strip inside the box ("Blue"). `order` sorts boxes, then columns, the way staff sort a pile.
 */
export type Shelf = { box: string; column: string; order: [box: number, column: number] };

/** Everything the shared inventory code needs to know about a game. */
export type GameModule = {
  id: string;
  name: string;
  finishes: Finish[];
  /** First one is the default. */
  languages: { code: string; name: string }[];
  /** Turns what staff type into the form stored in the catalog. */
  normalizeCollectorNumber(input: string): string;
  /** Refreshes card data. Must be safe to run again at any time. */
  sync(db: Db, options: SyncOptions): Promise<void>;
  /** Where each printing is kept; every ID must get an answer. */
  shelves(db: Db, printingIds: number[]): Promise<Map<number, Shelf>>;
  /** Where market prices come from, if anywhere. */
  prices?: {
    source: string;
    /** Today's prices; must work from the online app. */
    load(): Promise<PriceList>;
    /** The source's own complete list, from the internet or a downloaded file. */
    fullList(file?: string): Promise<PriceList>;
  };
};
