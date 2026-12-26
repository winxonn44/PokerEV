/**
 * PokerEV with some parts of its charts refilled from Top-X%'s hand order (E6: which part of the
 * charts' choice of hands costs chips?). Every chart keeps its size: % raised and % called.
 *   open      hands raised first in
 *   threeBet  hands raised facing a raise
 *   call      hands called facing a raise
 * All three from the charts is PokerEV; none is Top-X% by seat.
 * A hand can't be both a 3-bet and a call, so 3-bets are picked first; calls lose any hand already
 * 3-bet, and the gap is filled with the best hands left in the order.
 */
import type { Chart } from "../../src/charts";
import type { Hand } from "../../src/poker/hands";
import { RANKED, TOTAL_COMBOS, combos, percentOf, topPercent } from "./handRank169";
import { createPokerEV, type Ranges } from "./pokerev";
import type { PostflopStyle } from "./postflop";
import type { Agent } from "./types";

export const PARTS = ["open", "threeBet", "call"] as const;
export type Part = (typeof PARTS)[number];

/** `fromCharts`: the parts that keep the app's hands. */
export function mixedRanges(fromCharts: readonly Part[]): Ranges {
  const cache = new Map<Chart, ReturnType<Ranges>>();
  const build = (chart: Chart) => {
    const raisePart: Part = chart.id.startsWith("open/") ? "open" : "threeBet";
    const raise: Set<Hand> = fromCharts.includes(raisePart) ? chart.raise : topPercent(percentOf(chart.raise));
    const call = new Set<Hand>(fromCharts.includes("call") ? [...chart.call].filter((h) => !raise.has(h)) : []);
    const target = ((percentOf(chart.raise) + percentOf(chart.call)) / 100) * TOTAL_COMBOS;
    let c = 0;
    for (const h of [...raise, ...call]) c += combos(h);
    if (chart.call.size > 0)
      for (const h of RANKED) {
        if (raise.has(h) || call.has(h)) continue;
        if (c + combos(h) / 2 > target + 1e-6) break;
        call.add(h);
        c += combos(h);
      }
    return { raise, call };
  };
  return (chart) => {
    const r = cache.get(chart) ?? build(chart);
    cache.set(chart, r);
    return r;
  };
}

/** Bot name → the parts it takes from the app's charts. */
export const MIXES = {
  topxseat: [],
  "seat+open": ["open"],
  "seat+3bet": ["threeBet"],
  "seat+call": ["call"],
  "ev-open": ["threeBet", "call"],
  "ev-3bet": ["open", "call"],
  "ev-call": ["open", "threeBet"],
} as const satisfies Record<string, readonly Part[]>;
export type MixName = keyof typeof MIXES;

export const createMix = (name: MixName, postflop?: PostflopStyle): Agent => createPokerEV(postflop, name, mixedRanges(MIXES[name]));
