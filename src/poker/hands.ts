/** Ranks from high to low. Index 0 is the ace. */
export const RANKS = ["A", "K", "Q", "J", "T", "9", "8", "7", "6", "5", "4", "3", "2"] as const;
export type Rank = (typeof RANKS)[number];

/** A hand code like "AA", "AKs" or "AKo". The higher rank always comes first. */
export type Hand = string;

export function rankIndex(r: string): number {
  const i = RANKS.indexOf(r as Rank);
  if (i < 0) throw new Error(`Unknown rank "${r}"`);
  return i;
}

/**
 * The hand at a cell of the 13×13 grid.
 * Diagonal = pairs, above the diagonal (col > row) = suited, below = offsuit.
 */
export function gridHand(row: number, col: number): Hand {
  const a = RANKS[row];
  const b = RANKS[col];
  if (row === col) return a + b;
  return row < col ? a + b + "s" : b + a + "o";
}

/** All 169 starting hands, in grid order (row by row). */
export const ALL_HANDS: readonly Hand[] = RANKS.flatMap((_, row) =>
  RANKS.map((_, col) => gridHand(row, col)),
);

/** Where a hand sits in the grid. */
export function handCell(hand: Hand): { row: number; col: number } {
  const h = normalizeHand(hand);
  const i = rankIndex(h[0]);
  const j = rankIndex(h[1]);
  if (h.length === 2) return { row: i, col: i };
  return h[2] === "s" ? { row: i, col: j } : { row: j, col: i };
}

/**
 * Turns loose input into a hand code: "ka s" → "AKs", "TT" → "TT", "10Jo" → "JTo".
 * Throws on anything that isn't a valid hand.
 */
export function normalizeHand(input: string): Hand {
  const s = input.replace(/\s+/g, "").toUpperCase().replace(/10/g, "T");
  const m = /^([AKQJT2-9])([AKQJT2-9])([SO])?$/.exec(s);
  if (!m) throw new Error(`Not a hand: "${input}"`);
  let [, a, b, kind] = m;
  if (rankIndex(a) > rankIndex(b)) [a, b] = [b, a];
  if (a === b) {
    if (kind) throw new Error(`A pair can't be suited or offsuit: "${input}"`);
    return a + b;
  }
  if (!kind) throw new Error(`Say suited (s) or offsuit (o): "${input}"`);
  return a + b + kind.toLowerCase();
}

export function isPair(hand: Hand): boolean {
  return hand.length === 2;
}

export function isSuited(hand: Hand): boolean {
  return hand.endsWith("s");
}
