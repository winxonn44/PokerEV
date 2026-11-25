/**
 * The hand-value format both evaluators return: one whole number, bigger = better hand.
 *
 *   value = category << 20 | r0 << 16 | r1 << 12 | r2 << 8 | r3 << 4 | r4
 *
 * r0..r4 are ranks (0 = deuce … 12 = ace) in the order that breaks ties, unused slots 0:
 *   straight flush, straight   [high card]      (the wheel A-2-3-4-5 has high card 5, rank 3)
 *   quads                      [quad, kicker]
 *   full house                 [trips, pair]
 *   flush, high card           [5 ranks, high to low]
 *   trips                      [trips, kicker, kicker]
 *   two pair                   [high pair, low pair, kicker]
 *   pair                       [pair, kicker, kicker, kicker]
 *
 * Because the layout is fixed, two hands tie exactly when their values are equal.
 */
import { RANK_CHARS } from "./cards";

export const CATEGORIES = [
  "high card",
  "pair",
  "two pair",
  "trips",
  "straight",
  "flush",
  "full house",
  "quads",
  "straight flush",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const HIGH_CARD = 0, PAIR = 1, TWO_PAIR = 2, TRIPS = 3, STRAIGHT = 4,
  FLUSH = 5, FULL_HOUSE = 6, QUADS = 7, STRAIGHT_FLUSH = 8;

export function packValue(category: number, ranks: readonly number[]): number {
  let v = category << 20;
  for (let i = 0; i < ranks.length; i++) v |= ranks[i] << (16 - 4 * i);
  return v;
}

export const categoryOf = (value: number): number => value >> 20;

/** "full house, K over 7" style text, for logs and test failures. */
export function describeValue(value: number): string {
  const cat = categoryOf(value);
  const r = [16, 12, 8, 4, 0].map((s) => RANK_CHARS[(value >> s) & 15]);
  switch (cat) {
    case STRAIGHT_FLUSH: return `straight flush, ${r[0]} high`;
    case QUADS: return `quads ${r[0]}, ${r[1]} kicker`;
    case FULL_HOUSE: return `full house, ${r[0]} over ${r[1]}`;
    case FLUSH: return `flush ${r.join("")}`;
    case STRAIGHT: return `straight, ${r[0]} high`;
    case TRIPS: return `trips ${r[0]}, ${r[1]}${r[2]} kickers`;
    case TWO_PAIR: return `two pair ${r[0]} and ${r[1]}, ${r[2]} kicker`;
    case PAIR: return `pair of ${r[0]}, ${r[1]}${r[2]}${r[3]} kickers`;
    default: return `high card ${r.join("")}`;
  }
}
