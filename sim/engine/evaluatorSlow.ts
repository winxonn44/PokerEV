/**
 * THE ORACLE. Slow on purpose and written to be obviously correct: score every 5-card subset the
 * plain way (sort, group, compare) and keep the best. The fast evaluator is tested against this.
 * Never optimize this file; if it gets clever it stops being a useful check.
 */
import { rankOf, suitOf, type Card } from "./cards";
import {
  FLUSH, FULL_HOUSE, HIGH_CARD, PAIR, QUADS, STRAIGHT, STRAIGHT_FLUSH, TRIPS, TWO_PAIR, packValue,
} from "./handValue";

/** Value of exactly five cards. */
export function evaluate5Slow(cards: readonly Card[]): number {
  if (cards.length !== 5) throw new Error(`evaluate5Slow needs 5 cards, got ${cards.length}`);
  if (new Set(cards).size !== 5) throw new Error("evaluate5Slow got a repeated card");

  const ranks = cards.map(rankOf).sort((x, y) => y - x);
  const isFlush = cards.every((c) => suitOf(c) === suitOf(cards[0]));

  const distinct = [...new Set(ranks)]; // still high → low
  let straightHigh = -1;
  if (distinct.length === 5 && distinct[0] - distinct[4] === 4) straightHigh = distinct[0];
  if (distinct.join(",") === "12,3,2,1,0") straightHigh = 3; // A-2-3-4-5: the ace plays low

  // Group ranks by how often they appear, biggest group first, then higher rank first.
  const count = new Map<number, number>();
  for (const r of ranks) count.set(r, (count.get(r) ?? 0) + 1);
  const groups = [...count.entries()].sort((x, y) => y[1] - x[1] || y[0] - x[0]);
  const shape = groups.map((g) => g[1]).join("");
  const byGroup = groups.map((g) => g[0]);

  if (straightHigh >= 0 && isFlush) return packValue(STRAIGHT_FLUSH, [straightHigh]);
  if (shape === "41") return packValue(QUADS, byGroup);
  if (shape === "32") return packValue(FULL_HOUSE, byGroup);
  if (isFlush) return packValue(FLUSH, ranks);
  if (straightHigh >= 0) return packValue(STRAIGHT, [straightHigh]);
  if (shape === "311") return packValue(TRIPS, byGroup);
  if (shape === "221") return packValue(TWO_PAIR, byGroup);
  if (shape === "2111") return packValue(PAIR, byGroup);
  return packValue(HIGH_CARD, ranks);
}

/** Best value over every 5-card subset of 5–7 cards (21 subsets for 7). */
export function evaluateSlow(cards: readonly Card[]): number {
  const n = cards.length;
  if (n < 5 || n > 7) throw new Error(`evaluateSlow needs 5–7 cards, got ${n}`);
  let best = -1;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++)
          for (let e = d + 1; e < n; e++) {
            const v = evaluate5Slow([cards[a], cards[b], cards[c], cards[d], cards[e]]);
            if (v > best) best = v;
          }
  return best;
}
