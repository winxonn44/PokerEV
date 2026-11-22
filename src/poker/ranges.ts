import { RANKS, rankIndex, type Hand } from "./hands";

/**
 * Expands range shorthand into hand codes.
 *
 *   "AKs"      → AKs
 *   "22+"      → 22, 33, … AA
 *   "A2s+"     → A2s … AKs   (kicker goes up to just below the top card)
 *   "KTo+"     → KTo, KJo, KQo
 *   "99-66"    → 99, 88, 77, 66
 *   "A5s-A2s"  → A5s, A4s, A3s, A2s
 */
export function expandToken(token: string): Hand[] {
  const t = token.trim();

  // Pair range: "99-66"
  let m = /^([AKQJT2-9])\1-([AKQJT2-9])\2$/.exec(t);
  if (m) return span(m[1], m[2]).map((r) => r + r);

  // Pair plus: "22+"
  m = /^([AKQJT2-9])\1\+$/.exec(t);
  if (m) return RANKS.slice(0, rankIndex(m[1]) + 1).map((r) => r + r);

  // Single pair: "77"
  m = /^([AKQJT2-9])\1$/.exec(t);
  if (m) return [t];

  // Kicker range: "A5s-A2s"
  m = /^([AKQJT2-9])([AKQJT2-9])([so])-([AKQJT2-9])([AKQJT2-9])([so])$/.exec(t);
  if (m) {
    const [, hi, k1, s1, hi2, k2, s2] = m;
    if (hi !== hi2 || s1 !== s2) throw new Error(`Bad range "${token}": both ends need the same top card and kind`);
    checkUnpaired(hi, k1, token);
    checkUnpaired(hi, k2, token);
    return span(k1, k2).map((k) => hi + k + s1);
  }

  // Kicker plus: "A2s+"
  m = /^([AKQJT2-9])([AKQJT2-9])([so])\+$/.exec(t);
  if (m) {
    const [, hi, lo, kind] = m;
    checkUnpaired(hi, lo, token);
    return RANKS.slice(rankIndex(hi) + 1, rankIndex(lo) + 1).map((k) => hi + k + kind);
  }

  // Single unpaired hand: "AKs"
  m = /^([AKQJT2-9])([AKQJT2-9])([so])$/.exec(t);
  if (m) {
    checkUnpaired(m[1], m[2], token);
    return [t];
  }

  throw new Error(`Can't read range "${token}"`);
}

/** Expands a list of tokens into a set, failing on duplicates so chart typos surface. */
export function expandRange(tokens: readonly string[]): Set<Hand> {
  const out = new Set<Hand>();
  for (const token of tokens) {
    for (const h of expandToken(token)) {
      if (out.has(h)) throw new Error(`"${h}" is listed twice (in "${token}")`);
      out.add(h);
    }
  }
  return out;
}

function span(a: string, b: string): string[] {
  const i = rankIndex(a);
  const j = rankIndex(b);
  const [lo, hi] = i <= j ? [i, j] : [j, i];
  return RANKS.slice(lo, hi + 1) as unknown as string[];
}

function checkUnpaired(hi: string, kicker: string, token: string) {
  if (rankIndex(hi) >= rankIndex(kicker)) {
    throw new Error(`Bad range "${token}": put the higher card first`);
  }
}
