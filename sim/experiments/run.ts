/**
 * Experiment runner.
 *
 *   npm run sim -- <experiment> [--hands N] [--seed N] [--workers N] [--duplicate on|off] [--raw] [--no-save] [--json]
 *   npm run sim -- --list
 *
 * Plays every table in the config on worker threads, then reports each bot's bb/100 with a 95% CI,
 * bb/100 by seat, VPIP/PFR, and how many decisions came from charts vs glue. Saves a summary to
 * sim/results/summary/ (and with --raw, every unit's result to sim/results/raw/ for bootstrap CIs).
 * Exit code: 0 ok, 1 a check or self-check failed, 2 usage error.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { CHARTS } from "../../src/charts";
import { decide } from "../../src/poker/decide";
import { seatsFor } from "../../src/poker/seats";
import { handSeed } from "../engine/rng";
import { runBatch, type BatchResult, type Mode } from "./batch";
import { listConfigs, loadConfig, type ExperimentConfig, type TableConfig } from "./config";
import { containsZero, scaledDifference, slotWinRate, type WinRate } from "./stats";
import { runParallel } from "./worker";

const RESULTS = fileURLToPath(new URL("../results/", import.meta.url));

export interface SlotSummary extends WinRate {
  slot: number;
  agent: string;
  vpip: number;
  pfr: number;
  /** % of hands where this bot won chips. */
  handsWon: number;
}

export interface TableSummary {
  players: number;
  agents: string[];
  /** Postflop rule, if the table set one. */
  postflop?: string;
  mode: Mode;
  runSeed: number;
  units: number;
  hands: number;
  slots: SlotSummary[];
  /** bb/100 by seat, over all bots (in a mirror match this is the value of each seat). */
  seats: { seat: string; bb100: number }[];
  /** Slot 0's bb/100 in each seat (no CI: duplicate pairs the hands, so per-seat spread isn't tracked per slot). */
  slot0Seats: { seat: string; bb100: number }[];
  /** With `compare`: A minus B on the same cards, overall and by seat, with 95% CIs. */
  compare?: {
    a: string;
    b: string;
    overall: { bb100: number; se: number; ci: [number, number] };
    seats: { seat: string; bb100: number; se: number; ci: [number, number] }[];
  };
  showdownPct: number;
  /** Per bot that counts its decisions: share of preflop decisions made by glue rules, in %. */
  glue: Record<string, { preflop: number; chart: number; glue: number; gluePct: number }>;
  counters: Record<string, number>;
  check?: { rule: string; passed: boolean; detail: string };
  hash: number;
  seconds: number;
  handsPerSecond: number;
  rawFile?: string;
}

export interface RunSummary {
  experiment: string;
  status: "done";
  config: ExperimentConfig;
  engine: { chartsLoaded: number; selfCheck: { spot: string; hand: string; expected: string; got: string; ok: boolean } };
  environment: { commit: string; dirty: boolean; node: string; platform: string; cpu: string; cores: number; power: string; workers: number };
  tables: TableSummary[];
  passed: boolean;
  startedAt: string;
  seconds: number;
}

/** A known answer from the app's decide(), proving the sim runs the same code the app ships. */
export function selfCheck(): RunSummary["engine"] {
  const d = decide({ players: 6, seat: "BTN" }, "AKs");
  const got = d.kind === "action" ? d.action : d.kind;
  return {
    chartsLoaded: Object.keys(CHARTS).length,
    selfCheck: { spot: "6 players, BTN, folded to", hand: "AKs", expected: "raise", got, ok: got === "raise" },
  };
}

export interface RunOptions { workers?: number; raw?: boolean; save?: boolean }

export async function runExperiment(config: ExperimentConfig, opts: RunOptions = {}): Promise<RunSummary> {
  const workers = opts.workers ?? os.cpus().length;
  const started = new Date();
  const t0 = performance.now();
  const engine = selfCheck();
  const stamp = started.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const tables: TableSummary[] = [];
  for (const [i, table] of config.tables.entries()) {
    tables.push(await runTable(config, table, i, workers, opts.raw ? `${config.id}-${stamp}-t${i}.csv` : undefined));
  }
  const summary: RunSummary = {
    experiment: config.id,
    status: "done",
    config,
    engine,
    environment: { ...environment(), workers },
    tables,
    passed: engine.selfCheck.ok && tables.every((t) => !t.check || t.check.passed),
    startedAt: started.toISOString(),
    seconds: (performance.now() - t0) / 1000,
  };
  if (opts.save !== false) {
    mkdirSync(`${RESULTS}summary`, { recursive: true });
    writeFileSync(`${RESULTS}summary/${config.id}-${stamp}.json`, JSON.stringify(summary, null, 2) + "\n");
  }
  return summary;
}

async function runTable(config: ExperimentConfig, table: TableConfig, index: number, workers: number, rawName?: string): Promise<TableSummary> {
  const n = table.players;
  const mode: Mode = config.duplicate ? "duplicate" : "rotate";
  const units = config.duplicate ? Math.ceil(config.hands / n) : config.hands;
  const runSeed = handSeed(config.seed, config.sameDecks ? 0 : index); // each table gets its own stream, unless they're to be paired
  const spec = { agents: table.agents, runSeed, mode, keepUnits: !!rawName, topx: config.topx, postflop: table.postflop, compare: table.compare ?? config.compare };
  const t = performance.now();
  const r: BatchResult = workers <= 1 ? runBatch({ ...spec, from: 0, to: units }) : await runParallel(spec, units, workers);
  const seconds = (performance.now() - t) / 1000;

  const seats = seatsFor(n);
  const slots = table.agents.map((agent, slot) => ({
    slot, agent, ...slotWinRate(r, slot), vpip: (100 * r.vpip[slot]) / r.hands, pfr: (100 * r.pfr[slot]) / r.hands, handsWon: (100 * r.won[slot]) / r.hands,
  }));
  const summary: TableSummary = {
    players: n,
    agents: table.agents,
    postflop: table.postflop,
    mode,
    runSeed,
    units: r.units,
    hands: r.hands,
    slots,
    seats: seats.map((seat, p) => ({ seat, bb100: r.positionSum[p] / r.hands })),
    slot0Seats: seats.map((seat, p) => ({ seat, bb100: r.slotSeatSum[p] / r.slotSeatHands[p] })),
    showdownPct: (100 * r.showdowns) / r.hands,
    glue: glueShares(r.counters),
    counters: r.counters,
    hash: r.hash,
    seconds,
    handsPerSecond: r.hands / seconds,
  };
  if (r.compare) {
    const c = r.compare;
    const pick = ({ bb100, se, ci }: { bb100: number; se: number; ci: [number, number] }) => ({ bb100, se, ci });
    summary.compare = {
      a: c.a,
      b: c.b,
      overall: pick(scaledDifference(c.allSum, c.allSumSq, r.units, c.allDivisor)),
      seats: seats.map((seat, p) => ({ seat, ...pick(scaledDifference(c.seatSum[p], c.seatSumSq[p], r.units, c.seatDivisor[p])) })),
    };
  }
  if (config.check === "exact-zero") {
    const bad = slots.filter((_, i) => r.slotSum[i] !== 0 || r.slotSumSq[i] !== 0);
    summary.check = {
      rule: "exact-zero",
      passed: bad.length === 0,
      detail: bad.length ? `nonzero sets for slot(s) ${bad.map((s) => s.slot).join(", ")}` : `all ${r.units.toLocaleString("en-US")} sets exactly 0 for every slot`,
    };
  } else if (config.check === "ci-contains-zero") {
    const s0 = slots[0];
    summary.check = {
      rule: "ci-contains-zero",
      passed: containsZero(s0),
      detail: `slot 0: ${fmt(s0.bb100)} bb/100, 95% CI [${fmt(s0.ci[0])}, ${fmt(s0.ci[1])}]`,
    };
  }
  if (rawName && r.unitResults) {
    mkdirSync(`${RESULTS}raw`, { recursive: true });
    const lines = [`unit,${table.agents.map((a, i) => `${a}_${i}`).join(",")}`];
    for (let u = 0; u < r.units; u++) lines.push(`${u},${Array.from(r.unitResults.subarray(u * n, (u + 1) * n)).join(",")}`);
    writeFileSync(`${RESULTS}raw/${rawName}`, lines.join("\n") + "\n");
    summary.rawFile = `sim/results/raw/${rawName}`;
  }
  return summary;
}

function glueShares(counters: Record<string, number>): TableSummary["glue"] {
  const out: TableSummary["glue"] = {};
  for (const [key, c] of Object.entries(counters)) {
    const [bot, source] = key.split(" ");
    if (source === "postflop") continue;
    const g = (out[bot] ??= { preflop: 0, chart: 0, glue: 0, gluePct: 0 });
    g.preflop += c;
    if (source.startsWith("glue:")) g.glue += c;
    else g.chart += c;
  }
  for (const g of Object.values(out)) g.gluePct = (100 * g.glue) / g.preflop;
  return out;
}

function environment() {
  let commit = "unknown";
  let dirty = false;
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() !== "";
  } catch {
    /* not a git checkout */
  }
  let power = "unknown";
  if (process.platform === "darwin") {
    try {
      const out = execFileSync("pmset", ["-g", "batt"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      power = out.includes("AC Power") ? "AC" : out.includes("Battery Power") ? "battery" : "unknown";
    } catch {
      /* no pmset */
    }
  }
  const cpus = os.cpus();
  return { commit, dirty, node: process.version, platform: `${process.platform}-${process.arch}`, cpu: cpus[0]?.model ?? "unknown", cores: cpus.length, power };
}

const fmt = (x: number) => (x >= 0 ? "+" : "") + x.toFixed(2);

function printHuman(s: RunSummary) {
  const c = s.config;
  const e = s.environment;
  console.log(`PokerEV sim · ${s.experiment}`);
  console.log(`  ${c.description}`);
  console.log(`  hypothesis: ${c.hypothesis}`);
  console.log(`  seed ${c.seed} · ${c.hands.toLocaleString("en-US")} hands per table · ${c.duplicate ? "duplicate" : "seats rotate every hand"}`);
  console.log(`  ${e.cpu} · ${e.workers} workers · Node ${e.node} · ${e.power} power · commit ${e.commit}${e.dirty ? " (uncommitted changes)" : ""}`);
  for (const t of s.tables) {
    console.log(`\n  ${t.players}-max${t.postflop ? ` · postflop: ${t.postflop}` : ""} · ${t.units.toLocaleString("en-US")} ${t.mode === "duplicate" ? "duplicate sets" : "hands"} · ${t.hands.toLocaleString("en-US")} hands · ${t.seconds.toFixed(1)} s (${Math.round(t.handsPerSecond / 1000)}k hands/s)`);
    console.log(`    ${"slot".padEnd(12)} ${"bb/100".padStart(8)}  ${"95% CI".padEnd(19)} ${"σ/100".padStart(7)} ${"VPIP".padStart(6)} ${"PFR".padStart(6)} ${"won".padStart(6)}`);
    for (const sl of t.slots)
      console.log(`    ${`${sl.slot} ${sl.agent}`.padEnd(12)} ${fmt(sl.bb100).padStart(8)}  [${fmt(sl.ci[0])}, ${fmt(sl.ci[1])}]`.padEnd(43) + ` ${sl.sigma100.toFixed(1).padStart(7)} ${sl.vpip.toFixed(1).padStart(5)}% ${sl.pfr.toFixed(1).padStart(5)}% ${sl.handsWon.toFixed(1).padStart(5)}%`);
    console.log(`    by seat: ${t.seats.map((x) => `${x.seat} ${fmt(x.bb100)}`).join(" · ")}`);
    console.log(`    slot 0 (${t.agents[0]}) by seat: ${t.slot0Seats.map((x) => `${x.seat} ${fmt(x.bb100)}`).join(" · ")}`);
    if (t.compare) {
      const o = t.compare.overall;
      console.log(`    ${t.compare.a} − ${t.compare.b}, same cards: ${fmt(o.bb100)} bb/100, 95% CI [${fmt(o.ci[0])}, ${fmt(o.ci[1])}]`);
      for (const x of t.compare.seats) console.log(`      ${x.seat.padEnd(6)} ${fmt(x.bb100).padStart(8)}  [${fmt(x.ci[0])}, ${fmt(x.ci[1])}]`);
    }
    for (const [bot, g] of Object.entries(t.glue)) console.log(`    ${bot} preflop decisions: ${g.gluePct.toFixed(1)}% glue, ${(100 - g.gluePct).toFixed(1)}% charts/ranges`);
    if (t.check) console.log(`    check ${t.check.rule}: ${t.check.passed ? "PASS" : "FAIL"} (${t.check.detail})`);
    if (t.rawFile) console.log(`    raw: ${t.rawFile}`);
  }
  console.log(`\n  ${s.passed ? "OK" : "FAILED"} in ${s.seconds.toFixed(1)} s`);
}

async function main(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      hands: { type: "string" },
      seed: { type: "string" },
      workers: { type: "string" },
      duplicate: { type: "string" },
      raw: { type: "boolean", default: false },
      "no-save": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      list: { type: "boolean", default: false },
    },
  });

  if (values.list) {
    console.log(listConfigs().join("\n"));
    return 0;
  }
  if (positionals.length !== 1) {
    console.error(`Usage: npm run sim -- <experiment> [--hands N] [--seed N] [--workers N] [--duplicate on|off] [--raw] [--no-save] [--json]\nExperiments: ${listConfigs().join(", ")}`);
    return 2;
  }

  const config = loadConfig(positionals[0]);
  if (values.hands !== undefined) config.hands = parseWhole(values.hands, "--hands", 1);
  if (values.seed !== undefined) config.seed = parseWhole(values.seed, "--seed", 0);
  if (values.duplicate !== undefined) {
    if (values.duplicate !== "on" && values.duplicate !== "off") throw new Error(`--duplicate must be on or off, got "${values.duplicate}"`);
    config.duplicate = values.duplicate === "on";
  }
  const workers = values.workers !== undefined ? parseWhole(values.workers, "--workers", 1) : undefined;
  if (config.tables.some((t) => Math.ceil(config.hands / (config.duplicate ? t.players : 1)) < 2))
    throw new Error("--hands is too small: each table needs at least 2 units for a standard deviation");

  const summary = await runExperiment(config, { workers, raw: values.raw, save: !values["no-save"] });
  if (values.json) console.log(JSON.stringify(summary, null, 2));
  else printHuman(summary);
  return summary.passed ? 0 : 1;
}

function parseWhole(s: string, flag: string, min: number): number {
  const n = Number(s);
  if (!Number.isInteger(n) || n < min || n > 0xffffffff) throw new Error(`${flag} must be a whole number ≥ ${min}, got "${s}"`);
  return n;
}

// Run only when called as a script, so tests can import from this file.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (err) => {
      console.error((err as Error).message);
      process.exitCode = 2;
    },
  );
}
