/**
 * The information boundary. An agent only ever sees a PlayerView: its own two cards, the board so
 * far, the chips, and the public action history. Never the deck or anyone else's cards.
 * Arrays are fresh copies, so an agent can't change the game by writing to them.
 */
import type { Seat } from "../../src/poker/seats";
import type { Card } from "./cards";
import type { LegalActions, Street, TableState } from "./rules";

export type Action =
  | { type: "fold" }
  | { type: "check" }
  | { type: "call" }
  /** Bet or raise to this many chips in total on this street. Must be one of `legal.raises`. */
  | { type: "raise"; to: number };

export interface ActionRecord {
  street: Street;
  position: number;
  type: "post" | "fold" | "check" | "call" | "bet" | "raise";
  /** Chips this action put in. */
  amount: number;
  /** The player's total on this street afterwards. */
  to: number;
  allIn: boolean;
}

export interface PlayerView {
  players: number;
  /** My position index (0 = first to act preflop). */
  position: number;
  seat: Seat;
  /** Every position's seat label, e.g. ["UTG", …, "BB"]. */
  seats: readonly Seat[];
  street: Street;
  hole: readonly [Card, Card];
  board: readonly Card[];
  /** Everything put in so far, all streets, including this street's bets. */
  pot: number;
  /** Chips I need to put in to call (before capping at my stack). */
  toCall: number;
  currentBet: number;
  stacks: readonly number[];
  bets: readonly number[];
  folded: readonly boolean[];
  history: readonly ActionRecord[];
  legal: LegalActions;
  bigBlind: number;
}

export function buildView(
  s: TableState,
  p: number,
  hole: readonly [Card, Card],
  board: readonly Card[],
  history: readonly ActionRecord[],
  legal: LegalActions,
  bigBlind: number,
): PlayerView {
  let pot = 0;
  for (let q = 0; q < s.geo.n; q++) pot += s.contrib[q];
  return {
    players: s.geo.n,
    position: p,
    seat: s.geo.seats[p],
    seats: s.geo.seats,
    street: s.street,
    hole: [hole[0], hole[1]],
    board: board.slice(),
    pot,
    toCall: s.currentBet - s.bet[p],
    currentBet: s.currentBet,
    stacks: s.stack.slice(),
    bets: s.bet.slice(),
    folded: s.folded.slice(),
    history: history.slice(),
    legal,
    bigBlind,
  };
}
