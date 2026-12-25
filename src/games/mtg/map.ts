import type { MtgFace } from "@/db/schema/mtg";
import { searchText } from "../text";

type RawFace = {
  oracle_id?: string; name: string; flavor_name?: string; mana_cost?: string; type_line?: string;
  oracle_text?: string; colors?: string[]; power?: string; toughness?: string; loyalty?: string;
  image_uris?: Record<string, string>; layout?: string; cmc?: number; illustration_id?: string;
};
/** The parts of a Scryfall card we use. */
export type ScryfallCard = RawFace & {
  id: string; lang: string; layout: string; games: string[]; finishes: string[];
  image_status?: string;
  set: string; set_name: string; set_type: string; collector_number: string; released_at: string;
  rarity: string; artist?: string; color_identity: string[]; legalities: Record<string, string>;
  frame?: string; border_color?: string; frame_effects?: string[]; promo_types?: string[];
  full_art?: boolean; textless?: boolean; oversized?: boolean; card_faces?: RawFace[];
  tcgplayer_id?: number; tcgplayer_etched_id?: number; cardmarket_id?: number;
};

/** Converts one Scryfall record into rows, or null when it is not a paper card. */
export function mapScryfallCard(c: ScryfallCard) {
  if (!c.games.includes("paper") || c.finishes.length === 0) return null;

  // "Reversible" cards print the same card on both sides, so the card's identity is on its face.
  const reversible = !c.oracle_id;
  const main: RawFace = reversible && c.card_faces?.[0] ? { ...c, ...c.card_faces[0] } : c;
  if (!main.oracle_id) throw new Error(`Scryfall card ${c.id} (${c.name}) has no oracle_id`);

  const faces = !reversible ? c.card_faces : undefined;
  const colors = main.colors ?? [...new Set(faces?.flatMap((f) => f.colors ?? []) ?? [])];
  // Before a card is scanned Scryfall serves a stand-in picture, which would mislead staff and the scanner.
  const images = ["missing", "placeholder"].includes(c.image_status ?? "") ? undefined
    : c.image_uris ?? c.card_faces?.[0]?.image_uris;
  const altName = c.flavor_name
    ?? (c.card_faces?.some((f) => f.flavor_name) ? c.card_faces.map((f) => f.flavor_name ?? f.name).join(" // ") : null);
  const promoTypes = c.promo_types ?? [];

  const art = c.illustration_id ?? c.card_faces?.[0]?.illustration_id ?? c.id;

  return {
    reversible,
    // Everything that visibly changes the card at a glance. Set symbol and number are too small to count.
    lookKey: [art, c.frame, c.border_color, c.full_art ? "full" : "", c.textless ? "textless" : "",
      [...(c.frame_effects ?? [])].sort().join("+"), c.lang].join("|"),
    set: { code: c.set, name: c.set_name, setType: c.set_type },
    card: { sourceId: main.oracle_id, name: main.name, searchName: searchText(main.name) },
    details: {
      colors, colorIdentity: c.color_identity,
      manaCost: main.mana_cost ?? null, manaValue: main.cmc ?? null, typeLine: main.type_line ?? null,
      oracleText: main.oracle_text ?? null, power: main.power ?? null, toughness: main.toughness ?? null,
      layout: main.layout ?? c.layout,
      faces: faces?.map((f): MtgFace => ({
        name: f.name, manaCost: f.mana_cost, typeLine: f.type_line, oracleText: f.oracle_text,
        colors: f.colors, power: f.power, toughness: f.toughness, loyalty: f.loyalty,
      })) ?? null,
      legalities: Object.fromEntries(Object.entries(c.legalities).filter(([, v]) => v !== "not_legal")),
    },
    printing: {
      sourceId: c.id, collectorNumber: c.collector_number, defaultLanguage: c.lang, rarity: c.rarity,
      artist: c.artist ?? null, altName, searchAltName: altName && searchText(altName),
      imageSmall: images?.thumb ?? images?.small ?? null, imageNormal: images?.normal ?? null, releasedAt: c.released_at,
    },
    printingDetails: {
      frame: c.frame ?? null, borderColor: c.border_color ?? null,
      frameEffects: c.frame_effects ?? [], promoTypes,
      fullArt: !!c.full_art, textless: !!c.textless, oversized: !!c.oversized,
      serialized: promoTypes.includes("serialized"),
    },
    finishes: c.finishes,
    externalIds: [
      { provider: "tcgplayer", finish: "", value: c.tcgplayer_id },
      { provider: "tcgplayer", finish: "etched", value: c.tcgplayer_etched_id },
      { provider: "cardmarket", finish: "", value: c.cardmarket_id },
    ].flatMap((e) => (e.value == null ? [] : [{ ...e, value: String(e.value) }])),
  };
}
export type MappedCard = NonNullable<ReturnType<typeof mapScryfallCard>>;
