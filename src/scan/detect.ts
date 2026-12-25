import type { Gray, Point, Quad } from "./hash";

/** Where the on-screen outline sits, in pixels of the frame being analysed. */
export type Guide = { x: number; y: number; width: number; height: number };

/** Camera frames are shrunk so the outline is this tall before analysis. */
export const GUIDE_HEIGHT = 300;
export const CARD_RATIO = 63 / 88;

type Line = { offset: number; slope: number; score: number };
const REACH = 0.13; // how far a card edge may be from the outline, relative to the card width
const SLOPES = Array.from({ length: 17 }, (_, i) => Math.tan(((i - 8) * Math.PI) / 180));
const PER_SIDE = 4;

/**
 * Finds likely card outlines near the guide, best first. A card has several parallel edges (sleeve, border, frame),
 * so this returns a few candidates and lets picture matching decide which one is right.
 */
export function findCards(img: Gray, guide: Guide, limit = 10): Quad[] {
  const { data, width, height } = img;
  const cx = guide.x + guide.width / 2, cy = guide.y + guide.height / 2;
  const reach = Math.round(guide.width * REACH);

  /** Strongest straight edges near one side. `upright` sides are left/right. */
  const side = (upright: boolean, base: number): Line[] => {
    const mid = upright ? cy : cx, half = (upright ? guide.height : guide.width) * 0.38;
    const step = upright ? 1 : width; // pixel distance across the edge
    const found: Line[] = [];
    for (const slope of SLOPES) for (let o = -reach; o <= reach; o++) {
      let sum = 0, n = 0;
      for (let t = -half; t <= half; t += 4) {
        const across = Math.round(base + o + slope * t), along = Math.round(mid + t);
        const x = upright ? across : along, y = upright ? along : across;
        if (x < 2 || y < 2 || x > width - 3 || y > height - 3) continue;
        const p = y * width + x;
        const d = data[p + step] + data[p + 2 * step] - data[p - step] - data[p - 2 * step];
        sum += d > 60 ? 60 : d < -60 ? -60 : d; // one bright spot must not outweigh a whole edge
        n++;
      }
      if (n > 10) found.push({ offset: base + o, slope, score: Math.abs(sum) / n });
    }
    found.sort((a, b) => b.score - a.score);
    const keep: Line[] = [];
    for (const l of found) {
      if (keep.every((k) => Math.abs(k.offset - l.offset) > 3)) keep.push(l);
      if (keep.length === PER_SIDE) break;
    }
    return keep;
  };

  const lefts = side(true, guide.x), rights = side(true, guide.x + guide.width);
  const tops = side(false, guide.y), bottoms = side(false, guide.y + guide.height);
  // x = v.offset + v.slope*(y-cy), y = h.offset + h.slope*(x-cx)
  const cross = (v: Line, h: Line): Point => {
    const x = (v.offset + v.slope * (h.offset - cy - h.slope * cx)) / (1 - v.slope * h.slope);
    return { x, y: h.offset + h.slope * (x - cx) };
  };
  const quads: { quad: Quad; score: number }[] = [];
  for (const l of lefts) for (const r of rights) {
    if (Math.abs(l.slope - r.slope) > 0.09) continue;
    for (const t of tops) for (const b of bottoms) {
      if (Math.abs(t.slope - b.slope) > 0.09 || Math.abs(t.slope + l.slope) > 0.11) continue;
      const off = Math.abs((r.offset - l.offset) / (b.offset - t.offset) / CARD_RATIO - 1);
      if (off > 0.07) continue;
      quads.push({ quad: [cross(l, t), cross(r, t), cross(r, b), cross(l, b)], score: (l.score + r.score + t.score + b.score) * (1 - 3 * off) });
    }
  }
  const best = quads.sort((a, b) => b.score - a.score).slice(0, limit).map((q) => q.quad);
  // The strongest edge is often the printed frame just inside the card, so also try a slightly larger outline.
  return [...best, ...best.slice(0, limit / 2).map((q) => grow(q, 1.07))];
}

function grow(quad: Quad, by: number): Quad {
  const x = quad.reduce((s, p) => s + p.x, 0) / 4, y = quad.reduce((s, p) => s + p.y, 0) / 4;
  return quad.map((p) => ({ x: x + (p.x - x) * by, y: y + (p.y - y) * by })) as Quad;
}
