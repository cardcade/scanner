import { THRESHOLDS } from "./thresholds";

/**
 * Turns a picture of a card into a 512-bit fingerprint that survives blur, glare and poor light.
 * The same code runs on the server (Scryfall pictures) and on the phone (camera frames).
 */
export type Gray = { data: Uint8Array | Uint8ClampedArray; width: number; height: number };
export type Point = { x: number; y: number };
/** Card corners: top left, top right, bottom right, bottom left. */
export type Quad = [Point, Point, Point, Point];

export const HASH_BYTES = 64;
const GRID = 32; // samples per side of each region
const FREQ = 16; // kept frequencies per side
/** Regions of the card, as fractions: nearly the whole card, then the usual art area. */
const REGIONS = [[0.04, 0.03, 0.96, 0.97], [0.08, 0.11, 0.92, 0.55]] as const;

export function toGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Gray {
  const data = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < data.length; i++, j += 4) data[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return { data, width, height };
}

export const fullImage = (g: Gray): Quad => [
  { x: 0, y: 0 }, { x: g.width - 1, y: 0 }, { x: g.width - 1, y: g.height - 1 }, { x: 0, y: g.height - 1 }];

/** Maps the unit square onto the quad (handles perspective). */
function homography([a, b, c, d]: Quad) {
  const dx1 = b.x - c.x, dx2 = d.x - c.x, sx = a.x - b.x + c.x - d.x;
  const dy1 = b.y - c.y, dy2 = d.y - c.y, sy = a.y - b.y + c.y - d.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  return [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y, g, h];
}

const COS = Array.from({ length: FREQ }, (_, u) =>
  Float32Array.from({ length: GRID }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / (2 * GRID))));

/** 512 numbers describing the coarse light/dark pattern, independent of brightness and contrast. */
export function features(img: Gray, quad: Quad): Float32Array {
  const m = homography(quad), out = new Float32Array(REGIONS.length * FREQ * FREQ);
  const cell = new Float32Array(GRID * GRID), rows = new Float32Array(GRID * FREQ);
  const SUB = 2, n = GRID * SUB;
  REGIONS.forEach(([x0, y0, x1, y1], r) => {
    cell.fill(0);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = x0 + ((i + 0.5) / n) * (x1 - x0), v = y0 + ((j + 0.5) / n) * (y1 - y0);
      const w = m[6] * u + m[7] * v + 1;
      const x = Math.min(Math.max((m[0] * u + m[1] * v + m[2]) / w, 0), img.width - 1.001);
      const y = Math.min(Math.max((m[3] * u + m[4] * v + m[5]) / w, 0), img.height - 1.001);
      const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, p = yi * img.width + xi;
      cell[((j / SUB) | 0) * GRID + ((i / SUB) | 0)] +=
        (img.data[p] * (1 - fx) + img.data[p + 1] * fx) * (1 - fy)
        + (img.data[p + img.width] * (1 - fx) + img.data[p + img.width + 1] * fx) * fy;
    }
    let mean = 0, sq = 0;
    for (const v of cell) mean += v;
    mean /= cell.length;
    for (let i = 0; i < cell.length; i++) { cell[i] -= mean; sq += cell[i] ** 2; }
    const scale = 1 / (Math.sqrt(sq) || 1);
    for (let y = 0; y < GRID; y++) for (let u = 0; u < FREQ; u++) {
      let s = 0;
      for (let x = 0; x < GRID; x++) s += cell[y * GRID + x] * COS[u][x];
      rows[y * FREQ + u] = s * scale;
    }
    for (let v = 0; v < FREQ; v++) for (let u = 0; u < FREQ; u++) {
      let s = 0;
      for (let y = 0; y < GRID; y++) s += rows[y * FREQ + u] * COS[v][y];
      out[(r * FREQ + v) * FREQ + u] = s;
    }
  });
  return out;
}

/** One bit per number: is it above what is typical for a card? */
export function hash(img: Gray, quad: Quad): Uint32Array {
  const f = features(img, quad), out = new Uint32Array(HASH_BYTES / 4);
  for (let i = 0; i < f.length; i++) if (f[i] > THRESHOLDS[i]) out[i >> 5] |= 1 << (i & 31);
  return out;
}
