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
  /** Where market prices come from, if anywhere. */
  prices?: {
    source: string;
    /** Today's prices; must work from the online app. */
    load(): Promise<PriceList>;
    /** The source's own complete list, from the internet or a downloaded file. */
    fullList(file?: string): Promise<PriceList>;
  };
};
