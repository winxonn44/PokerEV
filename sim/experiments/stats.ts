/**
 * Win rates and confidence intervals.
 *
 * bb/100 = big blinds won per 100 hands. With 1 BB = 100 chips, that's numerically the average
 * number of chips won per hand.
 *
 * The unit of analysis is what the batch counted: a hand, or with duplicate a whole set (one deck
 * played in every rotation). Hands inside a set are paired, so they're not independent; the set is.
 * CI: normal approximation, mean ± 1.96·SE. (analysis/ checks it against a bootstrap in S5.)
 */
import type { BatchResult } from "./batch";

export const Z95 = 1.959963984540054;

export interface WinRate {
  /** Big blinds won per 100 hands. */
  bb100: number;
  /** Standard error of bb100. */
  se: number;
  /** 95% confidence interval for bb100. */
  ci: [number, number];
  /**
   * Spread per 100 hands, in big blinds, as if hands were independent: the number comparable across
   * modes (duplicate's should be smaller) and with the plan's σ ≈ 80–120 estimate.
   */
  sigma100: number;
  units: number;
  hands: number;
}

/** Win rate from per-unit sums. `handsPerUnit` = 1, or the number of rotations for duplicate. */
export function winRate(sum: number, sumSq: number, units: number, handsPerUnit: number): WinRate {
  if (units < 2) throw new Error("Need at least 2 units for a standard deviation");
  const mean = sum / units;
  const variance = Math.max(0, (sumSq - units * mean * mean) / (units - 1));
  const sd = Math.sqrt(variance);
  const bb100 = mean / handsPerUnit;
  const se = sd / handsPerUnit / Math.sqrt(units);
  return {
    bb100,
    se,
    ci: [bb100 - Z95 * se, bb100 + Z95 * se],
    sigma100: sd / Math.sqrt(handsPerUnit) / 10, // chips per hand → BB (÷100) per 100 hands (×√100)
    units,
    hands: units * handsPerUnit,
  };
}

export function slotWinRate(r: BatchResult, slot: number): WinRate {
  const perUnit = r.hands / r.units;
  return winRate(r.slotSum[slot], r.slotSumSq[slot], r.units, perUnit);
}

/**
 * Paired difference between two slots, per unit (E3: PokerEV − Top-X% on the same cards). Needs the
 * per-unit results (keepUnits). Pairing removes the shared luck, so this is much tighter than
 * comparing two separate intervals.
 */
export function pairedDifference(r: BatchResult, a: number, b: number): WinRate {
  if (!r.unitResults) throw new Error("pairedDifference needs per-unit results (keepUnits)");
  const n = r.slotSum.length;
  let sum = 0, sumSq = 0;
  for (let u = 0; u < r.units; u++) {
    const d = r.unitResults[u * n + a] - r.unitResults[u * n + b];
    sum += d;
    sumSq += d * d;
  }
  return winRate(sum, sumSq, r.units, r.hands / r.units);
}

export const containsZero = (w: WinRate) => w.ci[0] <= 0 && w.ci[1] >= 0;

/**
 * A per-unit difference stored scaled by a whole-number divisor (see CompareSums): bb/100 and its 95%
 * CI for "A minus B", per hand.
 */
export function scaledDifference(sum: number, sumSq: number, units: number, divisor: number): Pick<WinRate, "bb100" | "se" | "ci" | "units"> {
  const w = winRate(sum, sumSq, units, divisor);
  return { bb100: w.bb100, se: w.se, ci: w.ci, units };
}
