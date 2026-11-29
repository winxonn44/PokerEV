/**
 * Reads the preflop situation out of a PlayerView's public history, and the glue rules that more than
 * one bot shares. Every rule here is written up in glue/rules.md.
 */
import type { Hand } from "../../src/poker/hands";
import { expandRange } from "../../src/poker/ranges";
import type { Seat } from "../../src/poker/seats";
import { toHandClass } from "../engine/cards";
import type { Action, PlayerView } from "../engine/view";
import { giveUp, jam, passive } from "./actions";
import vs3bet from "./glue/vs3bet.json";

export interface PreflopSpot {
  hand: Hand;
  seat: Seat;
  /** Raises so far this street (the open is 1, a 3-bet is 2, …). */
  raises: number;
  /** Position of the first raiser, or -1. */
  firstRaiser: number;
  /** Calls before any raise. */
  limpers: number;
  /** Calls after the most recent raise. */
  callersAfterRaise: number;
  /** My last action this street, if I've acted (blinds don't count). */
  myLast: "raise" | "call" | "check" | null;
  /** Did I make the first raise? */
  iOpened: boolean;
  /** Raises made after my last action. */
  raisesSinceMine: number;
}

export function readPreflop(v: PlayerView): PreflopSpot {
  const spot: PreflopSpot = {
    hand: toHandClass(v.hole[0], v.hole[1]),
    seat: v.seat,
    raises: 0,
    firstRaiser: -1,
    limpers: 0,
    callersAfterRaise: 0,
    myLast: null,
    iOpened: false,
    raisesSinceMine: 0,
  };
  for (const r of v.history) {
    if (r.street !== 0 || r.type === "post" || r.type === "fold") continue;
    const mine = r.position === v.position;
    if (r.type === "raise" || r.type === "bet") {
      spot.raises++;
      if (spot.raises === 1) { spot.firstRaiser = r.position; spot.iOpened = mine; }
      spot.callersAfterRaise = 0;
      if (mine) { spot.myLast = "raise"; spot.raisesSinceMine = 0; } else if (spot.myLast) spot.raisesSinceMine++;
    } else if (r.type === "call") {
      if (spot.raises === 0) spot.limpers++;
      else spot.callersAfterRaise++;
      if (mine) { spot.myLast = "call"; spot.raisesSinceMine = 0; }
    } else if (mine) spot.myLast = "check";
  }
  return spot;
}

/** Facing a 3-bet: 4-bet all-in with these, call with those (glue/vs3bet.json). */
export const JAM = expandRange(vs3bet.jam);
export const CALL_3BET = expandRange(vs3bet.call);

export type Decided = { action: Action; source: string };

/**
 * Glue for every preflop decision after the first one, and for cold 3-bets. Shared by PokerEV and
 * Top-X% so the control differs from PokerEV only in its first-decision ranges.
 *   - I opened and got 3-bet once → jam JAM, call CALL_3BET, fold the rest      ("glue:vs-3bet")
 *   - I 3-bet (or raised again) and got raised → jam/call JAM, fold the rest     ("glue:vs-4bet")
 *   - I called and someone raised behind (a squeeze) → jam JAM, fold the rest     ("glue:after-calling")
 *   - Two or more raises before I act (cold) → jam JAM, fold the rest            ("glue:cold-3bet")
 * Returns null when it's a first decision that the bot's own ranges should answer.
 */
export function sharedPreflopGlue(v: PlayerView, s: PreflopSpot): Decided | null {
  if (s.myLast === "raise") {
    if (s.iOpened && s.raises === 2)
      return { source: "glue:vs-3bet", action: JAM.has(s.hand) ? jam(v) : CALL_3BET.has(s.hand) ? passive(v) : giveUp(v) };
    return { source: "glue:vs-4bet", action: JAM.has(s.hand) ? jam(v) : giveUp(v) };
  }
  if (s.myLast === "call" || s.myLast === "check")
    return { source: "glue:after-calling", action: JAM.has(s.hand) ? jam(v) : giveUp(v) };
  if (s.raises >= 2) return { source: "glue:cold-3bet", action: JAM.has(s.hand) ? jam(v) : giveUp(v) };
  return null;
}

/** "Raise plus callers": 3-bet only the raise hands; call only pairs and suited aces from the call hands. */
export function multiwayCall(hand: Hand): boolean {
  return hand.length === 2 || (hand[0] === "A" && hand[2] === "s");
}
