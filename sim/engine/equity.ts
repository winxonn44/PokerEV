/**
 * Heads-up all-in equity, two ways: exact (every possible board) and Monte Carlo (seeded).
 * Used to sanity-check the evaluator against well-known matchups, and later by analysis tools.
 */
import { DECK_SIZE, type Card } from "./cards";
import { evaluate } from "./evaluator";
import { Rng } from "./rng";

export interface Equity {
  /** Share of the pot hand A wins on average: (wins + ties / 2) / boards. */
  equity: number;
  wins: number;
  ties: number;
  losses: number;
  boards: number;
}

function check(a: readonly Card[], b: readonly Card[]) {
  if (a.length !== 2 || b.length !== 2) throw new Error("Each hand needs exactly two cards");
  if (new Set([...a, ...b]).size !== 4) throw new Error("The two hands share a card");
}

function result(wins: number, ties: number, losses: number): Equity {
  const boards = wins + ties + losses;
  return { equity: (wins + ties / 2) / boards, wins, ties, losses, boards };
}

/** Exact equity over all C(48,5) = 1,712,304 boards. */
export function exactEquity(a: readonly Card[], b: readonly Card[]): Equity {
  check(a, b);
  const rest: Card[] = [];
  for (let c = 0; c < DECK_SIZE; c++) if (!a.includes(c) && !b.includes(c)) rest.push(c);
  const ha = new Uint8Array([a[0], a[1], 0, 0, 0, 0, 0]);
  const hb = new Uint8Array([b[0], b[1], 0, 0, 0, 0, 0]);
  let wins = 0, ties = 0, losses = 0;
  const n = rest.length;
  for (let i = 0; i < n; i++) {
    ha[2] = hb[2] = rest[i];
    for (let j = i + 1; j < n; j++) {
      ha[3] = hb[3] = rest[j];
      for (let k = j + 1; k < n; k++) {
        ha[4] = hb[4] = rest[k];
        for (let l = k + 1; l < n; l++) {
          ha[5] = hb[5] = rest[l];
          for (let m = l + 1; m < n; m++) {
            ha[6] = hb[6] = rest[m];
            const d = evaluate(ha) - evaluate(hb);
            if (d > 0) wins++;
            else if (d < 0) losses++;
            else ties++;
          }
        }
      }
    }
  }
  return result(wins, ties, losses);
}

/** Monte Carlo equity over `trials` random boards from a seeded generator. */
export function monteCarloEquity(a: readonly Card[], b: readonly Card[], trials: number, seed: number): Equity {
  check(a, b);
  const rest = new Uint8Array(DECK_SIZE - 4);
  let n = 0;
  for (let c = 0; c < DECK_SIZE; c++) if (!a.includes(c) && !b.includes(c)) rest[n++] = c;
  const rng = new Rng(seed);
  const ha = new Uint8Array([a[0], a[1], 0, 0, 0, 0, 0]);
  const hb = new Uint8Array([b[0], b[1], 0, 0, 0, 0, 0]);
  let wins = 0, ties = 0, losses = 0;
  for (let t = 0; t < trials; t++) {
    // Partial Fisher–Yates: the first five slots become a uniform random board.
    for (let i = 0; i < 5; i++) {
      const j = i + rng.int(n - i);
      const tmp = rest[i]; rest[i] = rest[j]; rest[j] = tmp;
      ha[2 + i] = hb[2 + i] = rest[i];
    }
    const d = evaluate(ha) - evaluate(hb);
    if (d > 0) wins++;
    else if (d < 0) losses++;
    else ties++;
  }
  return result(wins, ties, losses);
}
