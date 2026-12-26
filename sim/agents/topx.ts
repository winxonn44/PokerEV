/**
 * Top-X%: the control for experiment E3, "PokerEV minus position awareness".
 * Same structure and the same glue as PokerEV, but one set of ranges for every seat, cut from the
 * fixed hand order (handRank169) instead of the app's per-seat charts:
 *   folded to me, or limpers in front → raise the top `open`%, fold the rest (BB: raise the 3-bet set, check the rest)
 *   facing one raise                  → 3-bet the top `threeBet`%, call the next `call`%, fold the rest
 *   raise plus callers                → 3-bet the 3-bet set; call only pairs and suited aces from the call set
 *   everything later                  → the shared glue (vs-3bet, vs-4bet, cold 3-bet)
 * After the flop: the shared rule.
 */
import { CHARTS, type ChartId } from "../../src/charts";
import { giveUp, passive, raiseMenu } from "./actions";
import { percentOf, topPercent } from "./handRank169";
import { postflopRule, type PostflopStyle } from "./postflop";
import { multiwayCall, readPreflop, sharedPreflopGlue } from "./preflop";
import type { Agent } from "./types";

export interface TopXOptions {
  /** % of combos to raise first in, from every seat. */
  open: number;
  /** % of combos to 3-bet facing one raise. */
  threeBet: number;
  /** % of combos to call facing one raise (the hands ranked right after the 3-bet set). */
  call: number;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const OPEN_6MAX: ChartId[] = ["open/LJ", "open/HJ", "open/CO", "open/BTN", "open/SB"];
const VS_RAISE: ChartId[] = [
  "vs/ip_early", "vs/ip_middle", "vs/ip_late", "vs/sb_early", "vs/sb_middle", "vs/sb_late",
  "vs/bb_early", "vs/bb_middle", "vs/bb_late", "vs/bb_sb",
];

/**
 * Default sizes: the plain averages of PokerEV's own 6-max charts, so Top-X% plays about as many hands
 * overall, just without adjusting for seat. E3 sets `open` to PokerEV's measured VPIP instead (S5).
 */
export const DEFAULT_TOPX: TopXOptions = {
  open: mean(OPEN_6MAX.map((id) => percentOf(CHARTS[id].raise))),
  threeBet: mean(VS_RAISE.map((id) => percentOf(CHARTS[id].raise))),
  call: mean(VS_RAISE.map((id) => percentOf(CHARTS[id].call))),
};

export function createTopX(opts: TopXOptions = DEFAULT_TOPX, postflop?: PostflopStyle): Agent {
  const playPostflop = postflopRule(postflop);
  const openSet = topPercent(opts.open);
  const threeBetSet = topPercent(opts.threeBet);
  const callSet = new Set([...topPercent(opts.threeBet + opts.call)].filter((h) => !threeBetSet.has(h)));
  const counters: Record<string, number> = {};
  const tally = (k: string) => (counters[k] = (counters[k] ?? 0) + 1);

  return {
    name: "topx",
    counters,
    act(v) {
      if (v.street > 0) {
        tally("postflop");
        return playPostflop(v);
      }
      const s = readPreflop(v);
      const glue = sharedPreflopGlue(v, s);
      if (glue) {
        tally(glue.source);
        return glue.action;
      }
      if (s.raises === 0) {
        if (s.seat === "BB") {
          tally("range:bb-vs-limp");
          return threeBetSet.has(s.hand) ? raiseMenu(v) : { type: "check" };
        }
        tally("range:open");
        return openSet.has(s.hand) ? raiseMenu(v) : giveUp(v);
      }
      if (s.callersAfterRaise === 0) {
        tally("range:vs-raise");
        return threeBetSet.has(s.hand) ? raiseMenu(v) : callSet.has(s.hand) ? passive(v) : giveUp(v);
      }
      tally("range:multiway");
      if (threeBetSet.has(s.hand)) return raiseMenu(v);
      return callSet.has(s.hand) && multiwayCall(s.hand) ? passive(v) : giveUp(v);
    },
  };
}
