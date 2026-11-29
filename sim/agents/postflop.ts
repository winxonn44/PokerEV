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
