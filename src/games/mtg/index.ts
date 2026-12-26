import type { GameModule } from "../types";
import { cardKingdomPrices, mtgjsonPrices } from "./prices";
import { loadTraits } from "./shelf";
import { syncScryfall } from "./sync";

export const mtg: GameModule = {
  id: "mtg",
  name: "Magic: The Gathering",
  shortName: "Magic",
  finishes: [
    { code: "nonfoil", name: "Nonfoil", short: "NF" },
    { code: "foil", name: "Foil", short: "F" },
    { code: "etched", name: "Etched foil", short: "E" },
  ],
  languages: [
    { code: "en", name: "English" }, { code: "ja", name: "Japanese" },
    { code: "de", name: "German" }, { code: "fr", name: "French" },
    { code: "it", name: "Italian" }, { code: "es", name: "Spanish" },
    { code: "pt", name: "Portuguese" }, { code: "ko", name: "Korean" },
    { code: "ru", name: "Russian" }, { code: "zhs", name: "Chinese (Simplified)" },
    { code: "zht", name: "Chinese (Traditional)" }, { code: "ph", name: "Phyrexian" },
    { code: "he", name: "Hebrew" }, { code: "la", name: "Latin" },
    { code: "grc", name: "Ancient Greek" }, { code: "ar", name: "Arabic" },
    { code: "sa", name: "Sanskrit" }, { code: "qya", name: "Quenya" },
    { code: "tlh", name: "Klingon" }, { code: "dw", name: "Dwarvish" },
  ],
  // Printed as "021/300" but catalogued as "21"; ★ has no key, so accept "*".
  normalizeCollectorNumber: (input) =>
    input.trim().split("/")[0].replace(/\*/g, "★").replace(/^0+(?=\d)/, ""),
  sync: syncScryfall,
  sortKeys: [{ code: "rarity", name: "Rarity" }, { code: "color", name: "Color" }, { code: "set", name: "Set" }],
  traits: loadTraits,
  prices: { source: "Card Kingdom", load: () => mtgjsonPrices(), fullList: cardKingdomPrices },
};
