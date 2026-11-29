/**
 * The bot under test. Its first preflop decision comes straight from the app: decide() with the same
 * charts the app ships. The spots the app doesn't cover use the written glue rules (glue/rules.md).
 * After the flop it plays the shared rule like every other non-trivial bot.
 * Every decision is counted by where it came from, so results can say how much is chart vs glue.
 */
import { CHARTS, type ChartId } from "../../src/charts";
import { actionIn, chartFor, decide } from "../../src/poker/decide";
import type { Seat } from "../../src/poker/seats";
import type { PlayerView } from "../engine/view";
import { giveUp, passive, raiseMenu } from "./actions";
import { sharedPostflop } from "./postflop";
import { multiwayCall, readPreflop, sharedPreflopGlue, type Decided } from "./preflop";
import type { Agent } from "./types";

/** With limpers in front: the open chart one step tighter. The SB uses CO, because BTN is wider than SB. */
const TIGHTER: Partial<Record<Seat, ChartId>> = {
  "UTG+1": "open/UTG",
  "UTG+2": "open/UTG+1",
  LJ: "open/UTG+2",
  HJ: "open/LJ",
  CO: "open/HJ",
  BTN: "open/CO",
  SB: "open/CO",
};

export function pokerevPreflop(v: PlayerView): Decided {
  const s = readPreflop(v);
  const glue = sharedPreflopGlue(v, s);
  if (glue) return glue;

  if (s.raises === 0) {
    if (s.limpers === 0) {
      // Folded to me: the app's open chart.
      const d = decide({ players: v.players, seat: s.seat }, s.hand);
      if (d.kind !== "action") throw new Error(`decide() gave a walk to ${s.seat}, who still has to act`);
      return { source: "chart:open", action: d.action === "raise" ? raiseMenu(v) : giveUp(v) };
    }
    if (s.seat === "BB") {
      // BB facing limps: raise the BB-vs-SB raise list (heads-up: BB vs BTN), check the rest.
      const chart = CHARTS[v.players === 2 ? "vs/hu_bb_btn" : "vs/bb_sb"];
      return { source: "glue:bb-vs-limp", action: chart.raise.has(s.hand) ? raiseMenu(v) : { type: "check" } };
    }
    // Limpers in front: raise with the next-tighter open chart (the menu adds 1 BB per limper), else fold.
    const chart = CHARTS[TIGHTER[s.seat] as ChartId];
    return { source: "glue:limpers", action: chart.raise.has(s.hand) ? raiseMenu(v) : giveUp(v) };
  }

  // Exactly one raise and I haven't acted.
  const raisedBy = v.seats[s.firstRaiser];
  if (s.callersAfterRaise === 0) {
    const d = decide({ players: v.players, seat: s.seat, raisedBy }, s.hand);
    if (d.kind !== "action") throw new Error("decide() gave a walk facing a raise");
    const action = d.action === "raise" ? raiseMenu(v) : d.action === "call" ? passive(v) : giveUp(v);
    return { source: "chart:vs-raise", action };
  }
  // Raise plus callers: the chart for the raiser; 3-bet the raise hands, call only pairs and suited aces.
  const chart = chartFor({ players: v.players, seat: s.seat, raisedBy });
  if (!chart) throw new Error("no chart facing a raise");
  const a = actionIn(chart, s.hand);
  const action = a === "raise" ? raiseMenu(v) : a === "call" && multiwayCall(s.hand) ? passive(v) : giveUp(v);
  return { source: "glue:multiway", action };
}

export function createPokerEV(): Agent {
  const counters: Record<string, number> = {};
  const tally = (k: string) => (counters[k] = (counters[k] ?? 0) + 1);
  return {
    name: "pokerev",
    counters,
    act(v) {
      if (v.street > 0) {
        tally("postflop");
        return sharedPostflop(v);
      }
      const d = pokerevPreflop(v);
      tally(d.source);
      return d.action;
    },
  };
}
