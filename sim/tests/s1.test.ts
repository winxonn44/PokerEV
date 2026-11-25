import { DECK_SIZE, cardToString, newDeck, parseCard, parseCards, toHandClass } from "../engine/cards";
import { exactEquity, monteCarloEquity } from "../engine/equity";
import { evaluate } from "../engine/evaluator";
import { evaluate5Slow, evaluateSlow } from "../engine/evaluatorSlow";
import { CATEGORIES, categoryOf, describeValue } from "../engine/handValue";
import { Rng, handSeed } from "../engine/rng";

const show = (cards: ArrayLike<number>) => Array.from(cards, cardToString).join(" ");

describe("S1: cards", () => {
  it("round-trips all 52 cards and uses rank*4+suit", () => {
    const names = new Set<string>();
    for (let c = 0; c < DECK_SIZE; c++) {
      names.add(cardToString(c));
      expect(parseCard(cardToString(c))).toBe(c);
    }
    expect(names.size).toBe(52);
    expect(parseCard("2s")).toBe(0);
    expect(parseCard("As")).toBe(48);
    expect(parseCard("Ac")).toBe(51);
  });

  it("parses lists and rejects bad or repeated cards", () => {
    expect(parseCards("AsKd 7h").map(cardToString)).toEqual(["As", "Kd", "7h"]);
    expect(() => parseCard("1s")).toThrow();
    expect(() => parseCards("AsAs")).toThrow(/twice/);
  });

  it("maps hole cards to the app's 169 classes", () => {
    const [As, Ks, Kd, Ah] = parseCards("As Ks Kd Ah");
    expect(toHandClass(As, Ks)).toBe("AKs");
    expect(toHandClass(Kd, As)).toBe("AKo");
    expect(toHandClass(As, Ah)).toBe("AA");
    expect(toHandClass(parseCard("2c"), parseCard("Td"))).toBe("T2o");
  });
});

describe("S1: seeded RNG", () => {
  it("same seed → same deck; different seed → different deck", () => {
    const deal = (seed: number) => Array.from(new Rng(seed).shuffle(newDeck()));
    expect(deal(42)).toEqual(deal(42));
    expect(deal(42)).not.toEqual(deal(43));
    expect(new Set(deal(42)).size).toBe(52); // still a permutation
  });

  it("hand seeds don't depend on order and don't collide in a run", () => {
    expect(handSeed(7, 1000)).toBe(handSeed(7, 1000));
    const seeds = new Set<number>();
    for (let i = 0; i < 100_000; i++) seeds.add(handSeed(20261122, i));
    expect(seeds.size).toBeGreaterThan(99_990); // 32-bit birthday collisions: ~1 expected
  });

  it("int(n) has no modulo bias and stays in range", () => {
    const rng = new Rng(1);
    const counts = new Array(3).fill(0);
    for (let i = 0; i < 300_000; i++) counts[rng.int(3)]++;
    for (const c of counts) expect(Math.abs(c - 100_000)).toBeLessThan(1_500); // ~5.8σ
  });

  it("shuffles evenly: chi-square over card × position on 1M shuffles", () => {
    const rng = new Rng(20261123);
    const deck = newDeck();
    const counts = new Uint32Array(52 * 52);
    const N = 1_000_000;
    for (let s = 0; s < N; s++) {
      rng.shuffle(deck);
      for (let p = 0; p < 52; p++) counts[deck[p] * 52 + p]++;
    }
    const expected = N / 52;
    let chi2 = 0;
    for (const c of counts) chi2 += (c - expected) ** 2 / expected;
    // Rows and columns each sum to N, so df = 51 × 51 = 2601, sd = √(2·2601) ≈ 72.
    expect(chi2).toBeGreaterThan(2601 - 5 * 72);
    expect(chi2).toBeLessThan(2601 + 5 * 72);
  });
});

describe("S1: evaluators", () => {
  const known: [string, string][] = [
    ["As Ks Qs Js Ts", "straight flush, A high"],
    ["5d 4d 3d 2d Ad Kc Kh", "straight flush, 5 high"], // steel wheel beats the pair of kings
    ["Ah 2c 3d 4s 5h", "straight, 5 high"],
    ["Ah 2c 3d 4s 5h 6c", "straight, 6 high"],
    ["Kh Kd Kc Ks 7h 7c 7d", "quads K, 7 kicker"],
    ["9h 9d 9c Qs Qh Qd 2c", "full house, Q over 9"], // two sets of trips
    ["9h 9d 9c Qs Qh 2d 2c", "full house, 9 over Q"],
    ["Ah Jh 9h 6h 4h 2h Kd", "flush AJ964"], // six hearts: best five count
    ["Kh Kd Qs Qc Jd Jh 2c", "two pair K and Q, J kicker"], // three pairs
    ["7h 7d 7c As 2c 9d 4s", "trips 7, A9 kickers"],
    ["Ah Ad 9c 8s 4c 3d 2h", "pair of A, 984 kickers"],
    ["Ah Kd 9c 8s 4c 3d 2h", "high card AK984"],
  ];
  it.each(known)("%s → %s (both evaluators)", (cards, text) => {
    const c = parseCards(cards);
    expect(describeValue(evaluateSlow(c))).toBe(text);
    expect(evaluate(c)).toBe(evaluateSlow(c));
  });

  it("all 2,598,960 five-card hands: exact category counts, and fast = slow on every one", () => {
    const slowCounts = new Array(9).fill(0);
    const hand = new Uint8Array(5);
    let mismatches = 0;
    let first = "";
    for (let a = 0; a < 52; a++)
      for (let b = a + 1; b < 52; b++)
        for (let c = b + 1; c < 52; c++)
          for (let d = c + 1; d < 52; d++)
            for (let e = d + 1; e < 52; e++) {
              hand[0] = a; hand[1] = b; hand[2] = c; hand[3] = d; hand[4] = e;
              const slow = evaluate5Slow([a, b, c, d, e]);
              slowCounts[categoryOf(slow)]++;
              if (evaluate(hand) !== slow && mismatches++ === 0) first = show(hand);
            }
    expect(first).toBe("");
    expect(mismatches).toBe(0);
    expect(Object.fromEntries(CATEGORIES.map((n, i) => [n, slowCounts[i]]))).toEqual({
      "high card": 1_302_540,
      pair: 1_098_240,
      "two pair": 123_552,
      trips: 54_912,
      straight: 10_200,
      flush: 5_108,
      "full house": 3_744,
      quads: 624,
      "straight flush": 40,
    });
    // 7,462 distinct values is the classic count of different 5-card hand strengths.
  });

  it("there are exactly 7,462 distinct five-card hand strengths", () => {
    const values = new Set<number>();
    const hand = new Uint8Array(5);
    for (let a = 0; a < 52; a++)
      for (let b = a + 1; b < 52; b++)
        for (let c = b + 1; c < 52; c++)
          for (let d = c + 1; d < 52; d++)
            for (let e = d + 1; e < 52; e++) {
              hand[0] = a; hand[1] = b; hand[2] = c; hand[3] = d; hand[4] = e;
              values.add(evaluate(hand));
            }
    expect(values.size).toBe(7_462);
  });

  it("fast = slow on 100k random 6- and 7-card hands (10M via npm run sim:verify)", () => {
    const rng = new Rng(7);
    const deck = newDeck();
    for (let t = 0; t < 100_000; t++) {
      rng.shuffle(deck);
      const n = t % 2 ? 7 : 6;
      const cards = deck.subarray(0, n);
      const fast = evaluate(cards);
      const slow = evaluateSlow(Array.from(cards));
      if (fast !== slow) expect(`${show(cards)}: ${describeValue(fast)}`).toBe(describeValue(slow));
    }
  });
});

describe("S1: equity spot checks", () => {
  const eq = (a: string, b: string) => exactEquity(parseCards(a), parseCards(b));

  it("AA vs KK ≈ 82%", () => {
    const e = eq("As Ah", "Kd Kc");
    expect(e.boards).toBe(1_712_304);
    expect(e.equity).toBeGreaterThan(0.80);
    expect(e.equity).toBeLessThan(0.83);
  });

  it("AKs vs QQ ≈ 46%", () => {
    const e = eq("As Ks", "Qh Qd");
    expect(e.equity).toBeGreaterThan(0.45);
    expect(e.equity).toBeLessThan(0.47);
  });

  it("AKo vs 22 ≈ 47–48%", () => {
    const e = eq("As Kd", "2h 2c");
    expect(e.equity).toBeGreaterThan(0.465);
    expect(e.equity).toBeLessThan(0.485);
  });

  it("Monte Carlo with the seeded RNG lands within 0.5% of the exact answer", () => {
    const a = parseCards("As Ks"), b = parseCards("Qh Qd");
    const exact = exactEquity(a, b).equity;
    const mc = monteCarloEquity(a, b, 1_000_000, 99).equity;
    expect(Math.abs(mc - exact)).toBeLessThan(0.005);
  });
});
