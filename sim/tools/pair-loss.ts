/**
 * E7's main measurement: PokerEV − Top-X% by seat, split by kind of hole cards, under each postflop
 * rule. Replays the "pokerev vs topxseat" tables of e7-pairs (all on the same decks), so the change
 * from the shared rule is paired deck by deck. Contributions of the kinds add up to each table's total.
 * CIs are per duplicate set (all six seats of a set together).
 * Saves sim/results/summary/by-hand-e7-pairs.json for analysis/report.py.
 *
 *   npx tsx sim/tools/pair-loss.ts [--hands N] [--no-save]
 */
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { createAgent } from "../agents";
import { newDeck, toHandClass } from "../engine/cards";
import { playHand } from "../engine/game";
import { Rng, handSeed } from "../engine/rng";
import { seating, slices } from "../experiments/batch";
import { loadConfig } from "../experiments/config";
import { HAND_KINDS, handKind } from "./handKinds";

const config = loadConfig("e7-pairs");
const tables = config.tables.filter((t) => t.compare?.[1] === "topxseat");
const n = 6;
/** The kinds, then "pairs 22–TT" (the pre-registered group), then every hand. */
const GROUPS = [...HAND_KINDS, "pairs 22–TT", "all hands"] as const;
const G = GROUPS.length;
const PAIRS = G - 2, ALL = G - 1;
/** Per table and group: sum and squares of the set difference, of its change from table 0, and PokerEV's own chips. */
const FIELDS = 5;

function play(from: number, to: number): Float64Array {
  const out = new Float64Array(tables.length * G * FIELDS);
  const bots = tables.map((t) => new Map(t.agents.map((a) => [a, createAgent(a, { postflop: t.postflop })])));
  const order = newDeck(), dealt = newDeck(), deck = newDeck();
  const runSeed = handSeed(config.seed, 0);
  const d = tables.map(() => new Float64Array(G)), own = tables.map(() => new Float64Array(G));
  const kindAt = new Array<number>(n);
  for (let u = from; u < to; u++) {
    dealt.set(order);
    new Rng(handSeed(runSeed, u)).shuffle(dealt);
    for (let p = 0; p < n; p++) kindAt[p] = HAND_KINDS.indexOf(handKind(toHandClass(dealt[2 * p], dealt[2 * p + 1])));
    tables.forEach((t, i) => {
      d[i].fill(0);
      own[i].fill(0);
      for (let k = 0; k < n; k++) {
        const seat = seating(n, k);
        deck.set(dealt);
        const h = playHand(seat.map((s) => bots[i].get(t.agents[s])!), deck, new Rng(1)); // these bots use no randomness
        for (let p = 0; p < n; p++) {
          const a = t.agents[seat[p]] === "pokerev";
          const x = a ? h.deltas[p] : -h.deltas[p];
          for (const g of kindAt[p] < 2 ? [kindAt[p], PAIRS, ALL] : [kindAt[p], ALL]) {
            d[i][g] += x;
            if (a) own[i][g] += x;
          }
        }
      }
      for (let g = 0; g < G; g++) {
        const at = (i * G + g) * FIELDS, change = d[i][g] - d[0][g];
        out[at] += d[i][g];
        out[at + 1] += d[i][g] ** 2;
        out[at + 2] += change;
        out[at + 3] += change ** 2;
        out[at + 4] += own[i][g];
      }
    });
  }
  return out;
}

if (!isMainThread) parentPort!.postMessage(play(workerData.from, workerData.to));
else {
  const { values } = parseArgs({ options: { hands: { type: "string", default: String(config.hands) }, "no-save": { type: "boolean", default: false } } });
  const units = Math.ceil(Number(values.hands) / n);
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
  const parts = await Promise.all(
    slices(units, os.cpus().length).map(([from, to]) => new Promise<Float64Array>((resolve, reject) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { from, to }, execArgv: ["--import", tsx] });
      w.once("message", resolve);
      w.once("error", reject);
    })),
  );
  const sum = (i: number) => parts.reduce((s, r) => s + r[i], 0);
  const scale = 1 / (3 * n); // three copies of each bot, six hands a set → bb/100
  const stat = (s: number, q: number) => {
    const mean = s / units;
    return { bb100: mean * scale, half: 1.959963984540054 * Math.sqrt((q / units - mean * mean) / (units - 1)) * scale };
  };
  const f = (x: { bb100: number; half: number }) => `${x.bb100 >= 0 ? "+" : ""}${x.bb100.toFixed(2)} ±${x.half.toFixed(2)}`.padStart(13);
  const rows = tables.map((t, i) => ({
    postflop: t.postflop,
    groups: GROUPS.map((name, g) => {
      const at = (i * G + g) * FIELDS;
      return { name, ...stat(sum(at), sum(at + 1)), change: stat(sum(at + 2), sum(at + 3)), pokerevOwn: (sum(at + 4) / units) * scale };
    }),
  }));
  console.log(`${units * n} hands per rule. PokerEV − Top-X% by seat, bb/100 | change from shared | what PokerEV itself wins with them`);
  for (const r of rows) {
    console.log(`\n${r.postflop}`);
    for (const g of r.groups) console.log(`  ${g.name.padEnd(14)} ${f(g)} | ${f(g.change)} | ${g.pokerevOwn.toFixed(2).padStart(7)}`);
  }
  if (!values["no-save"])
    writeFileSync(new URL("../results/summary/by-hand-e7-pairs.json", import.meta.url), JSON.stringify({ experiment: "e7-pairs", seed: config.seed, hands: units * n, rows }, null, 2) + "\n");
}
