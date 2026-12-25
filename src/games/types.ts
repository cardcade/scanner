import type { Db } from "@/db";

export type Finish = { code: string; name: string; short: string };

export type SyncOptions = {
  /** Read an already downloaded file instead of the internet. */
  file?: string;
  /** Only refresh these sets (quick; for a new release). */
  sets?: string[];
  log: (message: string) => void;
};

/** One finish of one printing, identified by the catalog's source ID. */
export type PriceRow = { sourceId: string; finish: string; nm: string; lp: string | null; mp: string | null; hp: string | null };
export type PriceList = { listDate: string; rows: PriceRow[] };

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
  prices?: { source: string; load(file?: string): Promise<PriceList> };
};
