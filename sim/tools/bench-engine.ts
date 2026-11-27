/**
 * Engine speed: hands per second on one core and on all cores, for a few table setups.
 *
 *   npm run sim:bench [-- --hands N] [--workers N]
 *
 * Run in the foreground on AC power; background runs get throttled (see EXPERIMENTS.md, S1).
 */
import os from "node:os";
import { parseArgs } from "node:util";
import { runBatch } from "../experiments/batch";
import type { AgentName } from "../experiments/config";
import { runParallel } from "../experiments/worker";

const { values } = parseArgs({
  options: { hands: { type: "string", default: "300000" }, workers: { type: "string", default: String(os.cpus().length) } },
});
const hands = Number(values.hands);
const workers = Number(values.workers);

const setups: [string, AgentName[]][] = [
  ["heads-up random", ["random", "random"]],
  ["6-max random", Array(6).fill("random")],
  ["6-max station", Array(6).fill("station")],
  ["9-max random", Array(9).fill("random")],
];

const k = (x: number) => `${Math.round(x / 1000)}k`;
console.log(`Engine speed · ${os.cpus()[0]?.model} · Node ${process.version} · ${hands.toLocaleString("en-US")} hands per setup`);
console.log(`${"setup".padEnd(18)} ${"1 core".padStart(10)} ${`${workers} workers`.padStart(12)}  actions/hand  showdown`);
for (const [label, agents] of setups) {
  runBatch({ agents, runSeed: 1, from: 0, to: 20_000 }); // warm up the JIT
  let t = performance.now();
  const one = runBatch({ agents, runSeed: 7, from: 0, to: hands });
  const single = hands / ((performance.now() - t) / 1000);
  t = performance.now();
  const many = await runParallel({ agents, runSeed: 7 }, hands * workers, workers);
  const multi = (hands * workers) / ((performance.now() - t) / 1000);
  if (many.hands !== hands * workers) throw new Error("worker run lost hands");
  console.log(
    `${label.padEnd(18)} ${(k(single) + "/s").padStart(10)} ${(k(multi) + "/s").padStart(12)}  ${(one.actions / one.hands).toFixed(1).padStart(12)}  ${((100 * one.showdowns) / one.hands).toFixed(0).padStart(7)}%`,
  );
}
