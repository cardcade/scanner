import type { SearchResult } from "@/inventory/search";

/**
 * Picks which printing to add when several share a picture: only locked sets, then ones sold in the wanted finish,
 * then the newest. `unsure` means another set was possible, so staff should look.
 */
export function chooseVersion(versions: SearchResult[], sets: string[], finish: string) {
  const inSets = sets.length ? versions.filter((v) => sets.includes(v.set)) : versions;
  const withFinish = inSets.filter((v) => v.finishes.some((f) => f.code === finish));
  const options = withFinish.length ? withFinish : inSets;
  const card = options[0];
  if (!card) return null;
  return { card, finish: withFinish.length ? finish : card.finishes[0].code, unsure: options.length > 1 };
}
