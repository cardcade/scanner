import { HASH_BYTES } from "./hash";

export type Match = {
  /** Distinct picture that matched. Several printings can share one. */
  look: number; card: number;
  /** Differing bits out of 512. Lower is better. */
  distance: number;
  /** How much further away the best different card was. */
  margin: number;
};

const WORDS = HASH_BYTES / 4;
/** Stored as [look id, card id, 16 words of fingerprint] per picture. */
export const RECORD_WORDS = 2 + WORDS;

function bits(v: number) {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Compares fingerprints against every known picture; keeps the best over all of them. */
export function findMatch(index: Uint32Array, hashes: Uint32Array[]): Match | null {
  const count = index.length / RECORD_WORDS;
  const best = new Uint16Array(count).fill(999);
  let top = -1;
  for (const h of hashes) for (let i = 0, p = 2; i < count; i++, p += RECORD_WORDS) {
    let d = 0;
    for (let w = 0; w < WORDS; w++) {
      d += bits(index[p + w] ^ h[w]);
      if (w === 7 && d > 110) { d = 999; break; } // hopeless halfway through
    }
    if (d < best[i]) { best[i] = d; if (top < 0 || d < best[top]) top = i; }
  }
  if (top < 0) return null;
  const card = index[top * RECORD_WORDS + 1];
  let second = 256;
  for (let i = 0; i < count; i++) if (best[i] < second && index[i * RECORD_WORDS + 1] !== card) second = best[i];
  return { look: index[top * RECORD_WORDS], card, distance: best[top], margin: second - best[top] };
}
