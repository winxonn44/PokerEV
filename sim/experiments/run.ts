/**
 * Experiment runner.
 *
 *   npm run sim -- <experiment> [--hands N] [--seed N] [--json]
 *   npm run sim -- --list
 *
 * S0 stub: loads and checks the config, proves the app's engine loads in Node, and prints the
 * run summary. The game engine exists (S2), but experiments need the PokerEV bot, which arrives in S3.
 */
import { execFileSync } from "node:child_process";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { CHARTS } from "../../src/charts";
import { decide } from "../../src/poker/decide";
import { listConfigs, loadConfig, type ExperimentConfig } from "./config";

export interface RunSummary {
  experiment: string;
  status: "stub";
  note: string;
  config: ExperimentConfig;
  engine: {
    chartsLoaded: number;
    /** A known answer from the app's decide(), proving the sim runs the same code the app ships. */
    selfCheck: { spot: string; hand: string; expected: string; got: string; ok: boolean };
  };
  environment: { commit: string; dirty: boolean; node: string; platform: string; cpu: string; cores: number };
  startedAt: string;
}

export function buildSummary(config: ExperimentConfig): RunSummary {
  const d = decide({ players: 6, seat: "BTN" }, "AKs");
  const got = d.kind === "action" ? d.action : d.kind;
  return {
    experiment: config.id,
    status: "stub",
    note: "No hands dealt yet: the PokerEV bot arrives in S3. (npm run sim:bench exercises the engine.)",
    config,
    engine: {
      chartsLoaded: Object.keys(CHARTS).length,
      selfCheck: { spot: "6 players, BTN, folded to", hand: "AKs", expected: "raise", got, ok: got === "raise" },
    },
    environment: environment(),
    startedAt: new Date().toISOString(),
  };
}

function environment(): RunSummary["environment"] {
  let commit = "unknown";
  let dirty = false;
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() !== "";
  } catch {
    /* not a git checkout: leave as unknown */
  }
  const cpus = os.cpus();
  return {
    commit,
    dirty,
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    cpu: cpus[0]?.model ?? "unknown",
    cores: cpus.length,
  };
}

function printHuman(s: RunSummary) {
  const c = s.config;
  const tables = c.tables.map((t) => `${t.players}-max [${t.agents.join(", ")}]`).join("; ");
  const e = s.environment;
  console.log(`PokerEV sim · ${s.experiment} (${s.status})`);
  console.log(`  ${c.description}`);
  console.log(`  hypothesis: ${c.hypothesis}`);
  console.log(`  tables:     ${tables}`);
  console.log(`  hands:      ${c.hands.toLocaleString("en-US")} per table · seed ${c.seed} · duplicate ${c.duplicate ? "on" : "off"}`);
  console.log(`  engine:     ${s.engine.chartsLoaded} charts loaded · self-check ${s.engine.selfCheck.hand} → ${s.engine.selfCheck.got} ${s.engine.selfCheck.ok ? "✓" : "✗ (expected raise)"}`);
  console.log(`  machine:    ${e.cpu} · ${e.cores} cores · Node ${e.node} · commit ${e.commit}${e.dirty ? " (uncommitted changes)" : ""}`);
  console.log(`  ${s.note}`);
}

function main(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      hands: { type: "string" },
      seed: { type: "string" },
      json: { type: "boolean", default: false },
      list: { type: "boolean", default: false },
    },
  });

  if (values.list) {
    console.log(listConfigs().join("\n"));
    return 0;
  }
  if (positionals.length !== 1) {
    console.error(`Usage: npm run sim -- <experiment> [--hands N] [--seed N] [--json]\nExperiments: ${listConfigs().join(", ")}`);
    return 2;
  }

  const config = loadConfig(positionals[0]);
  if (values.hands !== undefined) config.hands = parseWhole(values.hands, "--hands", 1);
  if (values.seed !== undefined) config.seed = parseWhole(values.seed, "--seed", 0);

  const summary = buildSummary(config);
  if (values.json) console.log(JSON.stringify(summary, null, 2));
  else printHuman(summary);
  return summary.engine.selfCheck.ok ? 0 : 1;
}

function parseWhole(s: string, flag: string, min: number): number {
  const n = Number(s);
  if (!Number.isInteger(n) || n < min || n > 0xffffffff) throw new Error(`${flag} must be a whole number ≥ ${min}, got "${s}"`);
  return n;
}

// Run only when called as a script, so tests can import buildSummary().
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 2;
  }
}
