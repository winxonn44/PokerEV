/**
 * A fixed preflop order of the 169 hands (best first, by equity against a random hand), and "top X%"
 * sets measured in combos out of 1,326, the same way the app's chart sizes are measured.
 * Built by sim/tools/build-hand-rank.ts; the JSON is committed so the order never changes between runs.
 */
import { isPair, isSuited, type Hand } from "../../src/poker/hands";
import data from "./handRank169.json";

export const RANKED: readonly Hand[] = data.hands.map((h) => h.hand);
if (RANKED.length !== 169 || new Set(RANKED).size !== 169) throw new Error("handRank169.json must list all 169 hands once");

export const TOTAL_COMBOS = 1326;
export const combos = (h: Hand): number => (isPair(h) ? 6 : isSuited(h) ? 4 : 12);

/** Share of all 1,326 combos a set of hands covers, in percent. */
export function percentOf(hands: Iterable<Hand>): number {
  let c = 0;
  for (const h of hands) c += combos(h);
  return (100 * c) / TOTAL_COMBOS;
}

/** The best hands that make up `pct`% of combos (to the nearest hand). */
export function topPercent(pct: number): Set<Hand> {
  const target = (pct / 100) * TOTAL_COMBOS;
  const out = new Set<Hand>();
  let c = 0;
  for (const h of RANKED) {
    const k = combos(h);
    if (c + k / 2 > target) break;
    out.add(h);
    c += k;
  }
  return out;
}
