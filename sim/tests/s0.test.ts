import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSummary, type RunSummary } from "../experiments/run";
import { listConfigs, loadConfig, validateConfig } from "../experiments/config";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const TSX = join(ROOT, "node_modules/.bin/tsx");
const RUN = join(ROOT, "sim/experiments/run.ts");

describe("S0: scaffold", () => {
  it("loads every config in sim/experiments/configs", () => {
    expect(listConfigs()).toContain("e0-mirror");
    for (const id of listConfigs()) expect(loadConfig(id).id).toBe(id);
  });

  it("e0-mirror is PokerEV against itself, heads-up and 6-max", () => {
    const c = loadConfig("e0-mirror");
    expect(c.tables.map((t) => t.players)).toEqual([2, 6]);
    expect(c.tables.flatMap((t) => t.agents).every((a) => a === "pokerev")).toBe(true);
    expect(c.duplicate).toBe(true);
  });

  it("rejects bad configs with every problem listed", () => {
    expect(() =>
      validateConfig({ id: "x", description: "", hypothesis: "", tables: [{ players: 3, agents: ["pokerev", "nobody"] }], hands: 0, seed: -1, duplicate: "yes" }),
    ).toThrow(/hypothesis[\s\S]*hands[\s\S]*seed[\s\S]*duplicate[\s\S]*3 players but 2 agents[\s\S]*unknown agent "nobody"/);
    expect(() => loadConfig("../secrets")).toThrow(/a–z/);
    expect(() => loadConfig("nope")).toThrow(/Available: .*e0-mirror/);
  });

  it("runs the app's decide() from the simulator", () => {
    const s = buildSummary(loadConfig("e0-mirror"));
    expect(s.engine.chartsLoaded).toBe(20);
    expect(s.engine.selfCheck.ok).toBe(true);
  });

  it("the CLI works through tsx, the way npm run sim calls it", () => {
    const out = execFileSync(TSX, [RUN, "e0-mirror", "--hands", "10", "--seed", "7", "--json"], { cwd: ROOT, encoding: "utf8" });
    const s = JSON.parse(out) as RunSummary;
    expect(s.experiment).toBe("e0-mirror");
    expect(s.config.hands).toBe(10);
    expect(s.config.seed).toBe(7);
    expect(s.engine.selfCheck.ok).toBe(true);
    expect(s.environment.node).toBe(process.version);
  });

  it("the CLI fails clearly on a bad experiment name", () => {
    expect(() => execFileSync(TSX, [RUN, "nope"], { cwd: ROOT, encoding: "utf8", stdio: "pipe" })).toThrow(/No experiment "nope"/);
  });
});
