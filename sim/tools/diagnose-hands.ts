/**
 * Which hands cost PokerEV against Top-X% by seat? Exploratory: it replays the first table of
 * e6-hands and splits its result by hole cards. In a duplicate set both bots play every seat with the
 * same cards, so each set gives one paired difference per seat, and it belongs to exactly one
 * (seat, hand). The numbers add up to the table's overall PokerEV − Top-X% by seat.
 *
 * Seats before the BB are grouped by what the two open ranges do with the hand:
 *   chart only   the chart opens it, the equity order doesn't
 *   order only   the equity order opens it, the chart doesn't
 *   both / neither
 * These hands also face raises, so a group's number isn't purely about opening.
 *
 *   npx tsx sim/tools/diagnose-hands.ts [--hands N]
 */
import os from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { CHARTS, type ChartId } from "../../src/charts";
import { seatsFor } from "../../src/poker/seats";
import { createAgent } from "../agents";
import { RANKED } from "../agents/handRank169";
import { mixedRanges } from "../agents/mixed";
import { newDeck, toHandClass } from "../engine/cards";
import { playHand } from "../engine/game";
import { Rng, handSeed } from "../engine/rng";
import { seating, slices } from "../experiments/batch";
import { loadConfig } from "../experiments/config";
import { HAND_KINDS, handKind } from "./handKinds";

const config = loadConfig("e6-hands");
const names = config.tables[0].agents;
const n = names.length;
const SEATS = seatsFor(n);
const index = new Map(RANKED.map((h, i) => [h, i]));
const cells = n * RANKED.length;

/** Sums per (seat, hand) of a set's difference, in chips × 3 (three copies of each bot), and squares. */
function play(from: number, to: number) {
  const bots = new Map(names.map((x) => [x, createAgent(x)]));
  const sum = new Float64Array(cells), sq = new Float64Array(cells);
  const order = newDeck(), deck = newDeck();
  const runSeed = handSeed(config.seed, 0);
  const d = new Array<number>(n);
  for (let u = from; u < to; u++) {
    d.fill(0);
    let holes: ReturnType<typeof playHand>["holes"] = [];
    for (let k = 0; k < n; k++) {
      const seat = seating(n, k);
      deck.set(order);
      new Rng(handSeed(runSeed, u)).shuffle(deck);
      const h = playHand(seat.map((i) => bots.get(names[i])!), deck, new Rng(1)); // neither bot uses randomness
      holes = h.holes;
      for (let p = 0; p < n; p++) d[p] += names[seat[p]] === "pokerev" ? h.deltas[p] : -h.deltas[p];
    }
    for (let p = 0; p < n; p++) {
      const i = p * RANKED.length + index.get(toHandClass(holes[p][0], holes[p][1]))!;
      sum[i] += d[p];
      sq[i] += d[p] * d[p];
    }
  }
  return { sum, sq };
}

if (!isMainThread) parentPort!.postMessage(play(workerData.from, workerData.to));
else {
  const { values } = parseArgs({ options: { hands: { type: "string", default: String(config.hands) } } });
  const units = Math.ceil(Number(values.hands) / n);
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
  const parts = await Promise.all(
    slices(units, os.cpus().length).map(([from, to]) => new Promise<ReturnType<typeof play>>((resolve, reject) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { from, to }, execArgv: ["--import", tsx] });
      w.once("message", resolve);
      w.once("error", reject);
    })),
  );
  const total = (ids: number[]) => {
    let s = 0, q = 0;
    for (const r of parts) for (const i of ids) { s += r.sum[i]; q += r.sq[i]; }
    // bb/100 over all seats: 3 copies of each bot, 6 seats. Sets are independent, so the variance adds up
    // (squares per seat; seats of one set are treated as independent, which is close enough here).
    const scale = 1 / (3 * n * units);
    return { bb: s * scale, half: 1.96 * Math.sqrt(q) * scale };
  };
  const show = (t: { bb: number; half: number }) => `${(t.bb >= 0 ? "+" : "") + t.bb.toFixed(2)} ±${t.half.toFixed(2)}`;
  const at = (p: number, h: string) => p * RANKED.length + index.get(h)!;
  console.log(`${units * n} hands. PokerEV − Top-X% by seat, bb/100 (contributions; they add up to the total)\n`);

  const equity = mixedRanges([]);
  const GROUPS = ["chart only", "order only", "both", "neither"] as const;
  const groupIds: Record<string, number[]> = Object.fromEntries(GROUPS.map((g) => [g, []]));
  SEATS.forEach((seat, p) => {
    if (seat === "BB") return;
    const chart = CHARTS[`open/${seat}` as ChartId];
    const order = equity(chart).raise;
    const g: Record<string, string[]> = Object.fromEntries(GROUPS.map((x) => [x, []]));
    for (const h of RANKED) g[chart.raise.has(h) ? (order.has(h) ? "both" : "chart only") : order.has(h) ? "order only" : "neither"].push(h);
    for (const x of GROUPS) groupIds[x].push(...g[x].map((h) => at(p, h)));
    console.log(`${seat.padEnd(4)} ${GROUPS.map((x) => `${x} ${show(total(g[x].map((h) => at(p, h))))}`).join(" | ")}`);
    console.log(`     chart only: ${g["chart only"].join(" ")}\n     order only: ${g["order only"].join(" ")}`);
  });
  const bb = RANKED.map((h) => at(n - 1, h));
  console.log(`BB   all hands ${show(total(bb))}\n`);
  for (const x of GROUPS) console.log(`LJ–SB ${x.padEnd(11)} ${show(total(groupIds[x]))}`);
  console.log(`Total ${show(total(Array.from({ length: cells }, (_, i) => i)))}`);

  console.log("\nBy kind of hand, all seats:");
  for (const k of HAND_KINDS) console.log(`  ${k.padEnd(14)} ${show(total(RANKED.filter((h) => handKind(h) === k).flatMap((h) => SEATS.map((_, p) => at(p, h)))))}`);

  const byHand = RANKED.map((h) => ({ h, ...total(SEATS.map((_, p) => at(p, h))) })).sort((a, b) => a.bb - b.bb);
  console.log(`\nWorst for PokerEV: ${byHand.slice(0, 15).map((x) => `${x.h} ${show(x)}`).join(", ")}`);
  console.log(`Best for PokerEV:  ${byHand.slice(-15).reverse().map((x) => `${x.h} ${show(x)}`).join(", ")}`);
}
