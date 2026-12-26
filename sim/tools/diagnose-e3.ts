/**
 * Where does PokerEV lose chips to Top-X% in E3? Exploratory: it replays the first hands of the E3
 * run itself, so it suggests explanations and proves none (E5 tests them on new decks).
 *
 * Every bot's hand goes in exactly one bucket, by how it left preflop:
 *   folded     folded before the flop (loses its blind, or whatever it had put in)
 *   took it    won before the flop, everyone else folded
 *   all-in     all-in before the flop and called
 *   raiser     saw the flop having made the last preflop raise
 *   caller     saw the flop otherwise
 * A bucket's number is PokerEV's chips in it per 100 hands dealt in that seat, minus Top-X%'s, so the
 * buckets of a seat add up to the seat's difference.
 *
 *   npx tsx sim/tools/diagnose-e3.ts [--hands N]
 */
import { parseArgs } from "node:util";
import { createAgent } from "../agents";
import { newDeck } from "../engine/cards";
import { playHand, type HandResult } from "../engine/game";
import { Rng, handSeed } from "../engine/rng";
import { seating } from "../experiments/batch";
import { loadConfig } from "../experiments/config";
import { seatsFor } from "../../src/poker/seats";

const { values } = parseArgs({ options: { hands: { type: "string", default: "3000000" } } });
const config = loadConfig("e3-position");
const names = config.tables[0].agents;
const n = names.length;
const units = Math.ceil(Number(values.hands) / n);
const BUCKETS = ["folded", "took it", "all-in", "raiser", "caller"] as const;
type Bucket = (typeof BUCKETS)[number];

function bucket(h: HandResult, p: number): Bucket {
  let raiser = -1, iFolded = false, iAllIn = false;
  for (const a of h.history) {
    if (a.street !== 0) break;
    if (a.type === "raise" || a.type === "bet") raiser = a.position;
    if (a.position === p) {
      if (a.type === "fold") iFolded = true;
      if (a.allIn) iAllIn = true;
    }
  }
  if (iFolded) return "folded";
  if (h.lastStreet === 0 && !h.showdown) return "took it";
  if (iAllIn) return "all-in";
  return raiser === p ? "raiser" : "caller";
}

const bots = { pokerev: createAgent("pokerev"), topx: createAgent("topx", { topx: config.topx }) };
const slots = names.map((x) => bots[x as keyof typeof bots]);
const cell = () => ({ sum: 0, count: 0 });
const table = seatsFor(n).map(() => Object.fromEntries(BUCKETS.map((b) => [b, { pokerev: cell(), topx: cell() }])) as unknown as Record<Bucket, Record<string, { sum: number; count: number }>>);
const deck = newDeck();
const order = newDeck();
const runSeed = handSeed(config.seed, 0);
for (let u = 0; u < units; u++) {
  for (let k = 0; k < n; k++) {
    const seat = seating(n, k);
    deck.set(order);
    new Rng(handSeed(runSeed, u)).shuffle(deck);
    const h = playHand(seat.map((i) => slots[i]), deck, new Rng(1)); // neither bot uses randomness
    for (let p = 0; p < n; p++) {
      const c = table[p][bucket(h, p)][names[seat[p]]];
      c.sum += h.deltas[p];
      c.count++;
    }
  }
}

const each = (units * n) / 2; // hands per bot in each seat, over its three copies
const f = (x: number, w = 9) => ((x >= 0 ? "+" : "") + x.toFixed(2)).padStart(w);
console.log(`${units * n} hands. PokerEV − Top-X%, bb/100 hands dealt; (how often: PokerEV% / Top-X%)\n`);
console.log("seat  " + BUCKETS.map((b) => b.padStart(24)).join("") + "    total");
const all = Object.fromEntries(BUCKETS.map((b) => [b, 0])) as Record<Bucket, number>;
seatsFor(n).forEach((s, p) => {
  let total = 0;
  const cells = BUCKETS.map((b) => {
    const { pokerev: a, topx: t } = table[p][b];
    const d = (a.sum - t.sum) / each;
    total += d;
    all[b] += d / n;
    return (f(d) + ` (${((100 * a.count) / each).toFixed(1)}/${((100 * t.count) / each).toFixed(1)})`).padStart(24);
  });
  console.log(s.padEnd(6) + cells.join("") + f(total));
});
console.log("All".padEnd(6) + BUCKETS.map((b) => f(all[b], 24)).join("") + f(BUCKETS.reduce((x, b) => x + all[b], 0)));
