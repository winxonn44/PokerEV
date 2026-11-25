/**
 * FAST evaluator for 5–7 cards, used in the simulator's hot loop.
 *
 * One pass over the cards builds 13-bit rank masks:
 *   suit[s]   ranks held in suit s           (flush check)
 *   seen1..4  ranks held at least 1/2/3/4 times
 * Then the category falls out of the masks, checked from best to worst, with two 8 KB lookup
 * tables (straight high card and the top-5 ranks of any mask). No sorting, no allocation.
 * Returns the same number as evaluatorSlow.ts (format in handValue.ts); tests check every 5-card
 * hand and millions of 7-card hands against it.
 */
import {
  FLUSH, FULL_HOUSE, HIGH_CARD, PAIR, QUADS, STRAIGHT, STRAIGHT_FLUSH, TRIPS, TWO_PAIR,
} from "./handValue";

const MASKS = 1 << 13;

/** STRAIGHT_HIGH[mask] = rank of the best straight's top card, or -1. The wheel counts as 5-high. */
const STRAIGHT_HIGH = new Int8Array(MASKS).fill(-1);
/** TOP5[mask] = the top five ranks of mask packed in nibbles 16,12,8,4,0 (zeros if fewer). */
const TOP5 = new Int32Array(MASKS);
const POPCOUNT = new Uint8Array(MASKS);

for (let m = 0; m < MASKS; m++) {
  for (let hi = 12; hi >= 4; hi--) {
    const run = 0b11111 << (hi - 4);
    if ((m & run) === run) { STRAIGHT_HIGH[m] = hi; break; }
  }
  if (STRAIGHT_HIGH[m] < 0 && (m & 0b1000000001111) === 0b1000000001111) STRAIGHT_HIGH[m] = 3;

  let packed = 0, n = 0;
  for (let r = 12; r >= 0; r--) {
    if (m & (1 << r)) {
      if (n < 5) packed |= r << (16 - 4 * n);
      n++;
    }
  }
  TOP5[m] = packed;
  POPCOUNT[m] = n;
}

const highBit = (m: number): number => 31 - Math.clz32(m);

/** Value of the best 5-card hand in `cards` (5–7 cards, 0–51, no repeats; not checked here). */
export function evaluate(cards: ArrayLike<number>): number {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
  let seen1 = 0, seen2 = 0, seen3 = 0, seen4 = 0;
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    const bit = 1 << (c >> 2);
    switch (c & 3) {
      case 0: s0 |= bit; break;
      case 1: s1 |= bit; break;
      case 2: s2 |= bit; break;
      default: s3 |= bit;
    }
    // Ripple the rank up the "held at least k times" masks.
    if (seen3 & bit) seen4 |= bit;
    else if (seen2 & bit) seen3 |= bit;
    else if (seen1 & bit) seen2 |= bit;
    else seen1 |= bit;
  }

  // With at most 7 cards only one suit can hold five.
  const flush =
    POPCOUNT[s0] >= 5 ? s0 : POPCOUNT[s1] >= 5 ? s1 : POPCOUNT[s2] >= 5 ? s2 : POPCOUNT[s3] >= 5 ? s3 : 0;

  if (flush) {
    const sf = STRAIGHT_HIGH[flush];
    if (sf >= 0) return (STRAIGHT_FLUSH << 20) | (sf << 16);
  }
  if (seen4) {
    const q = highBit(seen4);
    return (QUADS << 20) | (q << 16) | (highBit(seen1 & ~(1 << q)) << 12);
  }
  if (seen3) {
    const t = highBit(seen3);
    const pairs = seen2 & ~(1 << t); // a second set of trips counts as the pair
    if (pairs) return (FULL_HOUSE << 20) | (t << 16) | (highBit(pairs) << 12);
  }
  if (flush) return (FLUSH << 20) | TOP5[flush];

  const st = STRAIGHT_HIGH[seen1];
  if (st >= 0) return (STRAIGHT << 20) | (st << 16);

  if (seen3) {
    const t = highBit(seen3);
    // Kickers are the top two other ranks: shift TOP5 down one slot and keep two nibbles.
    return (TRIPS << 20) | (t << 16) | ((TOP5[seen1 & ~(1 << t)] >> 4) & 0xff00);
  }
  if (seen2) {
    const p1 = highBit(seen2);
    const rest = seen2 & ~(1 << p1);
    if (rest) {
      const p2 = highBit(rest);
      const k = highBit(seen1 & ~(1 << p1) & ~(1 << p2));
      return (TWO_PAIR << 20) | (p1 << 16) | (p2 << 12) | (k << 8);
    }
    return (PAIR << 20) | (p1 << 16) | ((TOP5[seen1 & ~(1 << p1)] >> 4) & 0xfff0);
  }
  return (HIGH_CARD << 20) | TOP5[seen1];
}
