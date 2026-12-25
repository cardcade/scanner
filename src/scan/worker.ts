import { findCards, type Guide } from "./detect";
import { hash, toGray } from "./hash";
import { findMatch, type Match } from "./match";

/** Runs recognition off the main thread so the camera picture stays smooth. */
export type ToWorker = { index: ArrayBuffer } | { pixels: ArrayBuffer; width: number; height: number; guide: Guide };
export type FromWorker = { match: Match | null };

let index = new Uint32Array(0);
const scope = self as unknown as { onmessage: (e: MessageEvent<ToWorker>) => void; postMessage: (m: FromWorker) => void };
scope.onmessage = ({ data }) => {
  if ("index" in data) { index = new Uint32Array(data.index); return; }
  const img = toGray(new Uint8ClampedArray(data.pixels), data.width, data.height);
  const quads = findCards(img, data.guide);
  scope.postMessage({ match: quads.length ? findMatch(index, quads.map((q) => hash(img, q))) : null });
};
