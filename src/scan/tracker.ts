import type { Match } from "./match";

/** Tuned on simulated camera frames; see docs/scanner.md. */
export const LIMITS = { sure: 130, sureMargin: 60, likely: 165, likelyMargin: 35, awayMs: 1200 };

/** Decides when a stream of camera results is one new card, so holding a card still adds it once. */
export class Tracker {
  private held: number | null = null;
  private lastSeen = 0;
  private candidate: number | null = null;

  /** Returns the match when it should be added, otherwise null. */
  next(match: Match | null, now: number): Match | null {
    const likely = match && match.distance <= LIMITS.likely && match.margin >= LIMITS.likelyMargin ? match : null;
    if (!likely) {
      this.candidate = null;
      if (this.held !== null && now - this.lastSeen > LIMITS.awayMs) this.held = null;
      return null;
    }
    if (likely.card === this.held) {
      this.lastSeen = now;
      return null;
    }
    const sure = likely.distance <= LIMITS.sure && likely.margin >= LIMITS.sureMargin;
    const repeated = this.candidate === likely.card;
    this.candidate = likely.card;
    if (!sure && !repeated) return null; // a weak match has to show up twice in a row
    this.held = likely.card;
    this.lastSeen = now;
    this.candidate = null;
    return likely;
  }
}
