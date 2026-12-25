/** "Lim-Dûl's Vault" -> "lim duls vault". Used for both stored names and typed searches. */
export function searchText(value: string): string {
  return value
    .normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(/[æÆ]/g, "ae").replace(/[œŒ]/g, "oe").replace(/[øØ]/g, "o")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
