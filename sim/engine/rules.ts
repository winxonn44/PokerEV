/**
 * Table geometry, blinds, and which actions are legal.
 *
 * Positions are indexes into the app's seatsFor(n): 0 is the first to act preflop and n-1 is the
 * BB (heads-up: 0 = BTN, who posts the small blind, and 1 = BB). Who sits where is the caller's
 * job; rotating seats between hands happens in S4.
 *
 * Chips are integers: 1 BB = 100. Every stack starts at 100 BB.
 *
 * Bet sizes come from a fixed menu (EXPERIMENT_PLAN §4) but the real rules still apply inside it:
 * a size below the minimum raise is bumped up to it, a size above the stack becomes all-in, and an
 * all-in smaller than a full raise doesn't reopen the betting for players who already acted.
 */
import { seatsFor, type Seat } from "../../src/poker/seats";

export const BB = 100;
export const SB = 50;
export const STACK = 100 * BB;
/** A street with more actions than this is a bug (a raise war the menu should have capped). */
export const MAX_ACTIONS_PER_STREET = 64;

export const STREETS = ["preflop", "flop", "turn", "river"] as const;
export type Street = 0 | 1 | 2 | 3;

export interface Geometry {
  n: number;
  seats: readonly Seat[];
  sbPos: number;
  bbPos: number;
  /** Who acts first to last, preflop. */
  preflopOrder: readonly number[];
  /** Who acts first to last after the flop; also the odd-chip order (first seat left of the button). */
  postflopOrder: readonly number[];
}

const GEOMETRY: Geometry[] = [];

export function geometry(n: number): Geometry {
  if (GEOMETRY[n]) return GEOMETRY[n];
  const seats = seatsFor(n);
  const all = seats.map((_, i) => i);
  const g: Geometry =
    n === 2
      ? // Heads-up: the button posts the small blind, acts first preflop and last after the flop.
        { n, seats, sbPos: 0, bbPos: 1, preflopOrder: [0, 1], postflopOrder: [1, 0] }
      : { n, seats, sbPos: n - 2, bbPos: n - 1, preflopOrder: all, postflopOrder: [n - 2, n - 1, ...all.slice(0, n - 2)] };
  GEOMETRY[n] = g;
  return g;
}

/** The betting state the rules need. game.ts owns and mutates it. */
export interface TableState {
  geo: Geometry;
  street: Street;
  /** Chips behind (not yet put in). */
  stack: number[];
  /** Chips put in on this street. */
  bet: number[];
  /** Chips put in this hand. */
  contrib: number[];
  folded: boolean[];
  allIn: boolean[];
  /** Has acted on this street (posting a blind doesn't count). */
  acted: boolean[];
  /** The bet level each seat last acted against; decides whether a short all-in reopened betting for them. */
  lastLevel: number[];
  /** Highest bet on this street. */
  currentBet: number;
  /** Size of the last full raise on this street (at least 1 BB). A raise must be at least this much more. */
  minRaise: number;
  /** Bets and raises on this street (preflop: the open is 1, the 3-bet is 2, …). */
  raises: number;
  /** Preflop players who just called the big blind before any raise. */
  limpers: number;
}

export interface LegalActions {
  /** Folding is only offered when there's something to call. */
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  /** Chips a call puts in (less than the full amount if it's all-in). */
  callAmount: number;
  /** Allowed raise sizes as "raise to" totals for this street, ascending. The last is all-in. Empty if raising isn't allowed. */
  raises: readonly number[];
  /** "bet" when nobody has bet this street yet, else "raise". */
  raiseKind: "bet" | "raise";
}

export function legalActions(s: TableState, p: number): LegalActions {
  const toCall = s.currentBet - s.bet[p];
  const callAmount = Math.min(toCall, s.stack[p]);
  return {
    canFold: toCall > 0,
    canCheck: toCall === 0,
    canCall: toCall > 0,
    callAmount,
    raises: raiseSizes(s, p),
    raiseKind: s.currentBet === 0 ? "bet" : "raise",
  };
}

function raiseSizes(s: TableState, p: number): number[] {
  const allInTo = s.bet[p] + s.stack[p];
  if (allInTo <= s.currentBet) return []; // can only call (maybe all-in for less)

  // A short all-in doesn't reopen the betting: someone who already acted may raise only if the
  // bet has gone up by at least a full raise since they last acted.
  if (s.acted[p] && s.currentBet - s.lastLevel[p] < s.minRaise) return [];

  // Pointless (and not offered) if nobody left could call it.
  let others = false;
  for (let q = 0; q < s.geo.n; q++) if (q !== p && !s.folded[q] && !s.allIn[q]) { others = true; break; }
  if (!others) return [];

  const minTo = s.currentBet + s.minRaise;
  const sizes = new Set<number>();
  for (const want of menu(s, p)) sizes.add(Math.min(Math.max(want, minTo), allInTo));
  sizes.add(allInTo);
  return [...sizes].sort((a, b) => a - b);
}

/** The menu's sizes before clamping to the legal range. All-in is always added on top. */
function menu(s: TableState, p: number): number[] {
  if (s.street === 0) {
    if (s.raises === 0) {
      // Open (or raise the limpers): 2.5 BB, 3 BB from the SB, +1 BB per limper.
      if (s.geo.seats[p] === "SB" && s.limpers === 0) return [3 * BB];
      return [2.5 * BB + s.limpers * BB];
    }
    if (s.raises === 1) {
      // 3-bet: 3× in position, 4× from the blinds (the app's rule).
      const seat = s.geo.seats[p];
      return [s.currentBet * (seat === "SB" || seat === "BB" ? 4 : 3)];
    }
    return []; // 4-bet and beyond: all-in only
  }
  if (s.currentBet === 0) {
    let pot = 0;
    for (let q = 0; q < s.geo.n; q++) pot += s.contrib[q];
    return [Math.max(BB, Math.floor(pot / 2)), pot]; // half pot, pot
  }
  return []; // postflop raise: all-in only
}
