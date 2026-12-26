import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { POSTFLOP_STYLES, type PostflopStyle } from "../agents/postflop";

/** Bots that can sit at a table. */
export const AGENT_NAMES = ["pokerev", "random", "station", "maniac", "rock", "topx", "topxseat", "seat+open", "seat+3bet", "seat+call", "ev-open", "ev-3bet", "ev-call"] as const;
export type AgentName = (typeof AGENT_NAMES)[number];

export interface TableConfig {
  /** 2–9 players. */
  players: number;
  /** One agent per seat, in seat order. With duplicate dealing they rotate through every seat. */
  agents: AgentName[];
  /** Postflop rule for this table (default "shared"). Only for tables of PokerEV and Top-X% bots. */
  postflop?: PostflopStyle;
  /** Overrides the experiment's `compare` for this table. */
  compare?: [AgentName, AgentName];
}

/** The bots whose postflop rule can be switched. */
const SWITCHABLE: readonly AgentName[] = AGENT_NAMES.filter((a) => !["random", "station", "maniac", "rock"].includes(a));

export interface ExperimentConfig {
  id: string;
  description: string;
  /** What we expect, written before running (EXPERIMENT_PLAN.md §5). */
  hypothesis: string;
  tables: TableConfig[];
  /** Hands per table, fixed before running (no stopping early). */
  hands: number;
  seed: number;
  /** Replay each deck with seats rotated, to cancel out card luck. Off: seats rotate every hand instead. */
  duplicate: boolean;
  /** Every table plays the same decks, so results can be paired across tables (E5). Off: each has its own. */
  sameDecks?: boolean;
  /**
   * Optional pass/fail rule, checked on every table (the run exits 1 if it fails):
   *   exact-zero        every slot wins exactly 0 on every unit (a duplicate mirror must)
   *   ci-contains-zero  slot 0's 95% CI for bb/100 contains 0 (slot 0 is the pre-registered one)
   */
  check?: Check;
  /** Settings for every Top-X% bot in this experiment, in % of combos (missing ones keep the defaults). */
  topx?: { open?: number; threeBet?: number; call?: number };
  /** Duplicate only: report bot A minus bot B on the same cards, overall and by seat (E3). */
  compare?: [AgentName, AgentName];
}

export const CHECKS = ["exact-zero", "ci-contains-zero"] as const;
export type Check = (typeof CHECKS)[number];

export const CONFIG_DIR = join(dirname(fileURLToPath(import.meta.url)), "configs");

export function listConfigs(): string[] {
  return readdirSync(CONFIG_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .sort();
}

export function loadConfig(id: string): ExperimentConfig {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Experiment names use a–z, 0–9 and dashes: "${id}"`);
  let text: string;
  try {
    text = readFileSync(join(CONFIG_DIR, `${id}.json`), "utf8");
  } catch {
    throw new Error(`No experiment "${id}". Available: ${listConfigs().join(", ")}`);
  }
  return validateConfig(JSON.parse(text), id);
}

/** Checks a parsed config and returns it typed. Throws with every problem found, not just the first. */
export function validateConfig(raw: unknown, source = "config"): ExperimentConfig {
  const problems: string[] = [];
  const c = raw as Partial<ExperimentConfig>;
  if (typeof c !== "object" || c === null) throw new Error(`${source}: not an object`);

  if (typeof c.id !== "string" || !c.id) problems.push("id must be a non-empty string");
  if (typeof c.description !== "string") problems.push("description must be a string");
  if (typeof c.hypothesis !== "string" || !c.hypothesis) problems.push("hypothesis must be written before running");
  if (!isPositiveInt(c.hands)) problems.push("hands must be a positive whole number");
  if (!Number.isInteger(c.seed) || (c.seed as number) < 0 || (c.seed as number) > 0xffffffff)
    problems.push("seed must be a whole number from 0 to 4294967295");
  if (typeof c.duplicate !== "boolean") problems.push("duplicate must be true or false");
  if (c.sameDecks !== undefined && typeof c.sameDecks !== "boolean") problems.push("sameDecks must be true or false");
  if (c.check !== undefined && !CHECKS.includes(c.check)) problems.push(`check must be one of: ${CHECKS.join(", ")}`);
  if (c.topx !== undefined) {
    if (typeof c.topx !== "object" || c.topx === null) problems.push("topx must be an object");
    else
      for (const [k, v] of Object.entries(c.topx)) {
        if (!["open", "threeBet", "call"].includes(k)) problems.push(`topx: unknown setting "${k}"`);
        else if (typeof v !== "number" || v < 0 || v > 100) problems.push(`topx.${k} must be a percentage from 0 to 100`);
      }
  }
  if (Array.isArray(c.tables))
    c.tables.forEach((t, i) => {
      if (t?.compare === undefined) return;
      const pair = t.compare;
      if (!Array.isArray(pair) || pair.length !== 2 || pair[0] === pair[1] || !pair.every((a) => Array.isArray(t.agents) && t.agents.includes(a)))
        problems.push(`tables[${i}].compare must be two different bots at that table`);
      else if (c.duplicate !== true) problems.push(`tables[${i}].compare needs duplicate: true`);
    });
  if (c.compare !== undefined) {
    if (!Array.isArray(c.compare) || c.compare.length !== 2 || c.compare.some((a) => !AGENT_NAMES.includes(a)) || c.compare[0] === c.compare[1])
      problems.push("compare must be two different bot names");
    else if (c.duplicate !== true) problems.push("compare needs duplicate: true");
    else if (Array.isArray(c.tables))
      c.tables.forEach((t, i) => {
        if (Array.isArray(t?.agents) && !c.compare!.every((a) => t.agents.includes(a))) problems.push(`tables[${i}] must seat both compared bots`);
      });
  }

  if (!Array.isArray(c.tables) || c.tables.length === 0) {
    problems.push("tables must be a non-empty list");
  } else {
    c.tables.forEach((t, i) => {
      if (!Number.isInteger(t?.players) || t.players < 2 || t.players > 9) problems.push(`tables[${i}].players must be 2–9`);
      if (!Array.isArray(t?.agents)) problems.push(`tables[${i}].agents must be a list`);
      else {
        if (t.agents.length !== t.players) problems.push(`tables[${i}] has ${t.players} players but ${t.agents.length} agents`);
        t.agents.forEach((a) => {
          if (!AGENT_NAMES.includes(a)) problems.push(`tables[${i}]: unknown agent "${a}" (known: ${AGENT_NAMES.join(", ")})`);
        });
        if (t.postflop !== undefined) {
          if (!POSTFLOP_STYLES.includes(t.postflop)) problems.push(`tables[${i}].postflop must be one of: ${POSTFLOP_STYLES.join(", ")}`);
          else if (!t.agents.every((a) => SWITCHABLE.includes(a))) problems.push(`tables[${i}].postflop only works with ${SWITCHABLE.join(", ")}`);
        }
      }
    });
  }

  if (problems.length) throw new Error(`${source}:\n  - ${problems.join("\n  - ")}`);
  return c as ExperimentConfig;
}

function isPositiveInt(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) > 0;
}
