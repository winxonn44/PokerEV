/**
 * Settling a hand's money: uncalled bets, main and side pots, split pots, odd chips.
 * Pure functions on plain arrays so they can be tested on hand-built cases.
 */

/**
 * Returns the part of the biggest contribution nobody matched (e.g. the last bet everyone folded to).
 * Mutates `contrib` and returns [position, refund], or null if nothing was uncalled.
 */
export function refundUncalled(contrib: number[]): [number, number] | null {
  let top = -1, first = 0, second = 0;
  for (let i = 0; i < contrib.length; i++) {
    if (contrib[i] > first) { second = first; first = contrib[i]; top = i; }
    else if (contrib[i] > second) second = contrib[i];
  }
  if (top < 0 || first === second) return null;
  contrib[top] = second;
  return [top, first - second];
}

/**
 * Splits the pot. `strength[i]` is the hand value of each player still in (bigger wins); folded
 * players can't win but their chips stay in the pots they reached.
 * Each side pot is shared by the best hands among players who put in at least that much. An odd chip
 * goes to the winner who comes first in `oddChipOrder` (the first seat left of the button).
 * Returns what each position receives. Call refundUncalled first.
 */
export function settlePots(
  contrib: readonly number[],
  folded: readonly boolean[],
  strength: readonly number[],
  oddChipOrder: readonly number[],
): number[] {
  const n = contrib.length;
  const payout = new Array<number>(n).fill(0);
  const levels = [...new Set(contrib.filter((c, i) => !folded[i] && c > 0))].sort((a, b) => a - b);
  if (levels.length === 0) throw new Error("settlePots: nobody is left in the hand");

  let prev = 0;
  let winners: number[] = [];
  for (const level of levels) {
    let amount = 0;
    for (let i = 0; i < n; i++) amount += Math.min(contrib[i], level) - Math.min(contrib[i], prev);

    let best = -1;
    for (const i of oddChipOrder) if (!folded[i] && contrib[i] >= level && strength[i] > best) best = strength[i];
    winners = oddChipOrder.filter((i) => !folded[i] && contrib[i] >= level && strength[i] === best);
    share(amount, winners, payout);
    prev = level;
  }

  // Chips above the top level can only come from players who folded; they go to the last pot's winners.
  let leftover = 0;
  for (let i = 0; i < n; i++) leftover += Math.max(0, contrib[i] - prev);
  if (leftover) share(leftover, winners, payout);
  return payout;
}

function share(amount: number, winners: readonly number[], payout: number[]) {
  const each = Math.floor(amount / winners.length);
  let odd = amount - each * winners.length;
  for (const w of winners) payout[w] += each + (odd-- > 0 ? 1 : 0);
}
