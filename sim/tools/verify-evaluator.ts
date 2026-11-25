/**
 * The long evaluator checks, too slow for every test run:
 *   1. all 133,784,560 seven-card hands → exact category counts (fast evaluator)
 *   2. N random 7-card hands → fast must equal the slow oracle (default 10M)
 *   3. throughput of the fast evaluator
 *
 *   npm run sim:verify [-- --random N] [--seed N]
 *
 * Exits 1 on any mismatch, printing the first few so they can be pinned as permanent tests.
 */
import { parseArgs } from "node:util";
import { cardToString, newDeck } from "../engine/cards";
import { evaluate } from "../engine/evaluator";
import { evaluateSlow } from "../engine/evaluatorSlow";
import { CATEGORIES, categoryOf, describeValue } from "../engine/handValue";
import { Rng } from "../engine/rng";

const SEVEN_CARD_COUNTS = [
  23_294_460, 58_627_800, 31_433_400, 6_461_620, 6_180_020, 4_047_644, 3_473_184, 224_848, 41_584,
];

const { values } = parseArgs({
  options: { random: { type: "string", default: "10000000" }, seed: { type: "string", default: "20261123" } },
});
const randomN = Number(values.random);
const seed = Number(values.seed);
let ok = true;
const fmt = (n: number) => n.toLocaleString("en-US");
const secs = (t: number) => ((performance.now() - t) / 1000).toFixed(1) + " s";

// 1. Every 7-card hand.
{
  const t = performance.now();
  const counts = new Array(9).fill(0);
  const h = new Uint8Array(7);
  for (let a = 0; a < 52; a++) { h[0] = a;
    for (let b = a + 1; b < 52; b++) { h[1] = b;
      for (let c = b + 1; c < 52; c++) { h[2] = c;
        for (let d = c + 1; d < 52; d++) { h[3] = d;
          for (let e = d + 1; e < 52; e++) { h[4] = e;
            for (let f = e + 1; f < 52; f++) { h[5] = f;
              for (let g = f + 1; g < 52; g++) { h[6] = g;
                counts[categoryOf(evaluate(h))]++;
              } } } } } } }
  const total = counts.reduce((x, y) => x + y, 0);
  console.log(`All ${fmt(total)} seven-card hands (${secs(t)}, ${(total / ((performance.now() - t) / 1000) / 1e6).toFixed(0)}M hands/s):`);
  CATEGORIES.forEach((name, i) => {
    const good = counts[i] === SEVEN_CARD_COUNTS[i];
    if (!good) ok = false;
    console.log(`  ${good ? "✓" : "✗"} ${name.padEnd(15)} ${fmt(counts[i]).padStart(11)}${good ? "" : `  expected ${fmt(SEVEN_CARD_COUNTS[i])}`}`);
  });
}

// 2. Fast vs the oracle on random hands.
{
  const t = performance.now();
  const rng = new Rng(seed);
  const deck = newDeck();
  const seven = deck.subarray(0, 7);
  let mismatches = 0;
  for (let i = 0; i < randomN; i++) {
    if (i && i % 1_000_000 === 0) console.error(`  … ${fmt(i)} checked (${secs(t)})`);
    rng.shuffle(deck);
    const fast = evaluate(seven);
    const slow = evaluateSlow(Array.from(seven));
    if (fast !== slow) {
      if (mismatches++ < 5)
        console.log(`  ✗ ${Array.from(seven, cardToString).join(" ")}: fast ${describeValue(fast)}, slow ${describeValue(slow)}`);
    }
  }
  if (mismatches) ok = false;
  console.log(`${mismatches ? "✗" : "✓"} fast = slow on ${fmt(randomN)} random 7-card hands, seed ${seed} (${mismatches} mismatches, ${secs(t)})`);
}

console.log(ok ? "Evaluator verified." : "Evaluator FAILED verification.");
process.exitCode = ok ? 0 : 1;
