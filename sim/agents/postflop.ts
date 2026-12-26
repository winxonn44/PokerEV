/**
 * THE SHARED POSTFLOP RULE (the control). PokerEV, Rock and Top-X% all play the flop, turn and river
 * with exactly this, so any difference between them comes from preflop, which is what the app does.
 * Deliberately simple and made-hand based (EXPERIMENT_PLAN §4):
 *
 *   strong  (two pair or better that uses my cards)  → bet pot / raise all-in
 *   medium  (top pair or an overpair)                 → bet half pot / call one bet, fold to a raise
 *   draw    (flush draw or open-ended straight draw)  → check / call if the call is ≤ 1/3 of the pot
 *   weak    (anything else)                           → check / fold; as the preflop raiser, bet half
 *                                                       pot on the flop if nobody has bet (a c-bet)
 */
import { rankOf, suitOf, type Card } from "../engine/cards";
import { evaluate } from "../engine/evaluator";
import { FLUSH, PAIR, QUADS, STRAIGHT, TRIPS, TWO_PAIR, HIGH_CARD, categoryOf } from "../engine/handValue";
import type { Action, PlayerView } from "../engine/view";
import { betAtLeast, giveUp, jam, passive } from "./actions";

export type MadeHand = "strong" | "medium" | "draw" | "weak";

/** What the board alone makes (3–5 cards). */
function boardCategory(board: readonly Card[]): number {
  if (board.length === 5) return categoryOf(evaluate(board));
  const counts = new Map<number, number>();
  for (const c of board) counts.set(rankOf(c), (counts.get(rankOf(c)) ?? 0) + 1);
  const m = [...counts.values()].sort((a, b) => b - a);
  if (m[0] === 4) return QUADS;
  if (m[0] === 3) return TRIPS;
  if (m[0] === 2) return m[1] === 2 ? TWO_PAIR : PAIR;
  return HIGH_CARD;
}

export function classify(hole: readonly [Card, Card], board: readonly Card[]): MadeHand {
  const cards = [hole[0], hole[1], ...board];
  const value = evaluate(cards);
  const cat = categoryOf(value);
  if (cat >= TWO_PAIR && cat > boardCategory(board)) return "strong";

  if (cat === PAIR) {
    const pairRank = (value >> 16) & 15;
    const top = Math.max(...board.map(rankOf));
    const [h0, h1] = [rankOf(hole[0]), rankOf(hole[1])];
    if (h0 === h1 && h0 > top) return "medium"; // overpair
    if (pairRank === top && (h0 === top || h1 === top)) return "medium"; // top pair
  }

  if (board.length < 5) {
    // Flush draw: four of a suit including one of my cards.
    if (cat < FLUSH) {
      for (let s = 0; s < 4; s++) {
        let k = 0;
        for (const c of cards) if (suitOf(c) === s) k++;
        if (k === 4 && (suitOf(hole[0]) === s || suitOf(hole[1]) === s)) return "draw";
      }
    }
    // Open-ended straight draw: four in a row that can be completed at either end, using one of my cards.
    // Windows start at 2 (2345 is open: A or 6) through T (TJQK: 9 or A); JQKA is one-ended.
    if (cat < STRAIGHT) {
      let mask = 0;
      for (const c of cards) mask |= 1 << rankOf(c);
      for (let r = 0; r <= 8; r++) {
        const w = 0b1111 << r;
        const mine = (1 << rankOf(hole[0])) | (1 << rankOf(hole[1]));
        if ((mask & w) === w && (mine & w) !== 0) return "draw";
      }
    }
  }
  return "weak";
}

/**
 * Postflop variants for E5 (does the E3 result come from play that ignores position?). Each adds one
 * use of position to the shared rule; strong and medium hands play the same in all three.
 *   shared    the frozen rule above. Every other experiment uses it.
 *   stab      + last to act and everyone checked: bet half pot with a weak hand or a draw, on the flop
 *               or turn, if I haven't bet since the flop (one bluff per hand)
 *   position  + the preflop raiser no longer c-bets a weak hand unless it's last to act
 * And for E7 (do the charts lose because these bots fold pairs too easily?), the shared rule plus:
 *   pocketpairs  a pocket pair below the board's top card calls one bet per hand (any size, never a
 *                raise) where the shared rule would fold it
 *   anypair      the same for any pair that uses one of my cards
 */
export const POSTFLOP_STYLES = ["shared", "stab", "position", "pocketpairs", "anypair"] as const;
export type PostflopStyle = (typeof POSTFLOP_STYLES)[number];

/** Nobody has bet, and everyone else who can still act has already checked this street. */
export function checkedToLast(v: PlayerView): boolean {
  if (v.toCall > 0) return false;
  const checked = new Set<number>();
  for (const r of v.history) if (r.street === v.street && r.type === "check") checked.add(r.position);
  for (let q = 0; q < v.players; q++)
    if (q !== v.position && !v.folded[q] && v.stacks[q] > 0 && !checked.has(q)) return false;
  return true;
}

/** A pair using at least one of my cards (not one the board makes alone). */
export function myPair(v: PlayerView): "pocket" | "board" | null {
  const value = evaluate([...v.hole, ...v.board]);
  if (categoryOf(value) !== PAIR) return null;
  const [h0, h1] = [rankOf(v.hole[0]), rankOf(v.hole[1])];
  if (h0 === h1) return "pocket";
  const pairRank = (value >> 16) & 15;
  return pairRank === h0 || pairRank === h1 ? "board" : null;
}

function callsWithPairs(pocketOnly: boolean): (v: PlayerView) => Action {
  return (v) => {
    const base = sharedPostflop(v);
    if (base.type !== "fold") return base;
    const betsThisStreet = v.history.filter((r) => r.street === v.street && (r.type === "bet" || r.type === "raise")).length;
    const calledBefore = v.history.some((r) => r.street > 0 && r.position === v.position && r.type === "call");
    if (betsThisStreet > 1 || calledBefore) return base;
    const pair = myPair(v);
    return pair === "pocket" || (pair === "board" && !pocketOnly) ? passive(v) : base;
  };
}

export function postflopRule(style: PostflopStyle = "shared"): (v: PlayerView) => Action {
  if (style === "shared") return sharedPostflop;
  if (style === "pocketpairs" || style === "anypair") return callsWithPairs(style === "pocketpairs");
  return (v) => {
    if (v.toCall > 0) return sharedPostflop(v);
    const made = classify(v.hole, v.board);
    if (made === "strong" || made === "medium") return sharedPostflop(v);
    if (checkedToLast(v)) {
      const alreadyBet = v.history.some((r) => r.street > 0 && r.position === v.position && (r.type === "bet" || r.type === "raise"));
      if (v.street < 3 && !alreadyBet) return betAtLeast(v, Math.floor(v.pot / 2));
      return { type: "check" };
    }
    return style === "position" ? { type: "check" } : sharedPostflop(v);
  };
}

export function sharedPostflop(v: PlayerView): Action {
  const made = classify(v.hole, v.board);
  const facing = v.toCall > 0;
  let betsThisStreet = 0;
  let preflopRaiser = -1;
  for (const r of v.history) {
    if (r.type !== "bet" && r.type !== "raise") continue;
    if (r.street === v.street) betsThisStreet++;
    if (r.street === 0) preflopRaiser = r.position;
  }

  switch (made) {
    case "strong":
      return facing ? jam(v) : betAtLeast(v, v.pot);
    case "medium":
      if (!facing) return betAtLeast(v, Math.floor(v.pot / 2));
      return betsThisStreet <= 1 ? passive(v) : giveUp(v);
    case "draw":
      if (!facing) return { type: "check" };
      return v.legal.callAmount * 3 <= v.pot ? passive(v) : giveUp(v);
    case "weak":
      if (!facing) {
        const cbet = v.street === 1 && preflopRaiser === v.position && betsThisStreet === 0;
        return cbet ? betAtLeast(v, Math.floor(v.pot / 2)) : { type: "check" };
      }
      return giveUp(v);
  }
}
