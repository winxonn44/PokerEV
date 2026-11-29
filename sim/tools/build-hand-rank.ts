/**
 * Builds sim/agents/handRank169.json: the 169 starting hands ordered by all-in equity against one
 * random hand (Monte Carlo, seeded). Rock and Top-X% use this order to pick "the top X%".
 * Run once and commit the output; the bots read the file, so the order never shifts between runs.
 *
 *   npx tsx sim/tools/build-hand-rank.ts [--trials N] [--seed N]
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { ALL_HANDS, isPair, isSuited } from "../../src/poker/hands";
import { RANK_CHARS, makeCard } from "../engine/cards";
import { evaluate } from "../engine/evaluator";
import { Rng } from "../engine/rng";

const { values } = parseArgs({ options: { trials: { type: "string", default: "400000" }, seed: { type: "string", default: "169" } } });
const trials = Number(values.trials);
const seed = Number(values.seed);

/** One concrete combo of a hand class (equity vs a random hand is the same for every combo). */
function combo(hand: string): [number, number] {
  const r1 = RANK_CHARS.indexOf(hand[0]);
  const r2 = RANK_CHARS.indexOf(hand[1]);
  if (isPair(hand)) return [makeCard(r1, 0), makeCard(r2, 1)];
  return isSuited(hand) ? [makeCard(r1, 0), makeCard(r2, 0)] : [makeCard(r1, 0), makeCard(r2, 1)];
}

const t0 = performance.now();
const rows = ALL_HANDS.map((hand, k) => {
  const [a, b] = combo(hand);
  const rest = new Uint8Array(50);
  let n = 0;
  for (let c = 0; c < 52; c++) if (c !== a && c !== b) rest[n++] = c;
  const rng = new Rng((seed * 1000 + k) >>> 0);
  const me = new Uint8Array([a, b, 0, 0, 0, 0, 0]);
  const opp = new Uint8Array(7);
  let score = 0;
  for (let t = 0; t < trials; t++) {
    for (let i = 0; i < 7; i++) {
      const j = i + rng.int(50 - i);
      const tmp = rest[i]; rest[i] = rest[j]; rest[j] = tmp;
    }
    opp[0] = rest[0]; opp[1] = rest[1];
    for (let i = 0; i < 5; i++) me[2 + i] = opp[2 + i] = rest[2 + i];
    const d = evaluate(me) - evaluate(opp);
    score += d > 0 ? 2 : d === 0 ? 1 : 0;
  }
  return { hand, equity: Math.round((score / (2 * trials)) * 1e5) / 1e5 };
});
rows.sort((x, y) => y.equity - x.equity || (x.hand < y.hand ? -1 : 1));

const out = {
  description: "The 169 starting hands, best first, by all-in equity against one random hand.",
  method: `Monte Carlo, ${trials.toLocaleString("en-US")} boards per hand, seed ${seed}. Built by sim/tools/build-hand-rank.ts.`,
  hands: rows,
};
const path = new URL("../agents/handRank169.json", import.meta.url);
const body = out.hands.map((r) => `    ${JSON.stringify(r)}`).join(",\n");
writeFileSync(
  path,
  `{\n  "description": ${JSON.stringify(out.description)},\n  "method": ${JSON.stringify(out.method)},\n  "hands": [\n${body}\n  ]\n}\n`,
);
console.log(`Wrote ${rows.length} hands in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
console.log("Top 5:", rows.slice(0, 5).map((r) => `${r.hand} ${(r.equity * 100).toFixed(1)}%`).join(", "));
console.log("Bottom 3:", rows.slice(-3).map((r) => `${r.hand} ${(r.equity * 100).toFixed(1)}%`).join(", "));
