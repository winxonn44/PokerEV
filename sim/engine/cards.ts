/**
 * Cards are the numbers 0–51: card = rank * 4 + suit.
 * Rank 0 is a deuce and 12 is an ace (the reverse of the app's grid order, so bigger = better).
 * Suit order is s, h, d, c, so "2s" = 0, "As" = 48 and "Ac" = 51.
 */
import { normalizeHand, type Hand } from "../../src/poker/hands";

export type Card = number;

export const RANK_CHARS = "23456789TJQKA";
export const SUIT_CHARS = "shdc";
export const DECK_SIZE = 52;

export const rankOf = (c: Card): number => c >> 2;
export const suitOf = (c: Card): number => c & 3;
export const makeCard = (rank: number, suit: number): Card => rank * 4 + suit;

export function parseCard(s: string): Card {
  if (s.length !== 2) throw new Error(`A card is two characters like "As" or "Td", got "${s}"`);
  const r = RANK_CHARS.indexOf(s[0].toUpperCase());
  const u = SUIT_CHARS.indexOf(s[1].toLowerCase());
  if (r < 0 || u < 0) throw new Error(`Unknown card "${s}"`);
  return makeCard(r, u);
}

/** "AsKd 7h" or "AsKd7h" → cards. Throws on a repeated card. */
export function parseCards(s: string): Card[] {
  const compact = s.replace(/[\s,]+/g, "");
  if (compact.length % 2) throw new Error(`Cards come in pairs of characters: "${s}"`);
  const cards: Card[] = [];
  for (let i = 0; i < compact.length; i += 2) {
    const c = parseCard(compact.slice(i, i + 2));
    if (cards.includes(c)) throw new Error(`Card ${cardToString(c)} appears twice in "${s}"`);
    cards.push(c);
  }
  return cards;
}

export function cardToString(c: Card): string {
  if (!Number.isInteger(c) || c < 0 || c >= DECK_SIZE) throw new Error(`Not a card: ${c}`);
  return RANK_CHARS[rankOf(c)] + SUIT_CHARS[suitOf(c)];
}

/** Two hole cards → the app's 169-class code: ("As","Ks") → "AKs". */
export function toHandClass(a: Card, b: Card): Hand {
  if (a === b) throw new Error(`Same card twice: ${cardToString(a)}`);
  const ra = RANK_CHARS[rankOf(a)];
  const rb = RANK_CHARS[rankOf(b)];
  if (ra === rb) return normalizeHand(ra + rb);
  return normalizeHand(ra + rb + (suitOf(a) === suitOf(b) ? "s" : "o"));
}

/** A fresh, ordered deck 0..51. */
export function newDeck(): Uint8Array {
  const d = new Uint8Array(DECK_SIZE);
  for (let i = 0; i < DECK_SIZE; i++) d[i] = i;
  return d;
}
