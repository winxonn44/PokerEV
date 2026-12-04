import { createAgent } from "../agents";
import type { Agent } from "../agents/types";
import type { Card } from "../engine/cards";
import { runBatch, seating, type BatchSpec } from "../experiments/batch";
import type { AgentName } from "../experiments/config";
import { loadConfig } from "../experiments/config";
import { runExperiment } from "../experiments/run";
import { containsZero, pairedDifference, winRate } from "../experiments/stats";
import { runParallel } from "../experiments/worker";

const SIX: AgentName[] = ["pokerev", "random", "station", "maniac", "rock", "topx"];

/** Wraps each bot so it records, per decision, the unit/rotation it's in, its position and its cards. */
function spying() {
  const seen: { bot: string; position: number; hole: readonly Card[]; handIndex: number }[] = [];
  let handIndex = -1;
  let lastBoardKey = "";
  const factory = (name: AgentName): Agent => {
    const inner = createAgent(name);
    return {
      name,
      act(v, rng) {
        // A new hand starts when the history is back to just the blinds.
        const key = `${v.history.length <= 2 && v.street === 0 ? "new" : "same"}`;
        if (key === "new" && lastBoardKey !== "new") handIndex++;
        lastBoardKey = key;
        seen.push({ bot: name, position: v.position, hole: v.hole, handIndex });
        return inner.act(v, rng);
      },
    };
  };
  return { seen, factory };
}

describe("S4: seating", () => {
  it("over a full rotation every slot sits in every position exactly once", () => {
    for (let n = 2; n <= 9; n++) {
      expect(seating(n, 0)).toEqual([...Array(n).keys()]);
      const at = Array.from({ length: n }, () => new Set<number>());
      for (let k = 0; k < n; k++) seating(n, k).forEach((slot, p) => at[slot].add(p));
      for (const s of at) expect(s.size).toBe(n);
    }
  });
});

describe("S4: duplicate dealing", () => {
  it("every rotation of a set gives each position the same cards, and each bot plays every position", () => {
    const { seen, factory } = spying();
    const r = runBatch({ agents: SIX, runSeed: 4, mode: "duplicate", from: 0, to: 50, factory });
    expect(r.hands).toBe(300);
    // Cards by (set, position) never change across that set's six rotations.
    const cards = new Map<string, string>();
    const positionsByBot = new Map<string, Set<number>>();
    for (const s of seen) {
      const set = Math.floor(s.handIndex / 6);
      const key = `${set}:${s.position}`;
      const hole = s.hole.join(",");
      if (cards.has(key)) expect(cards.get(key)).toBe(hole);
      else cards.set(key, hole);
      if (!positionsByBot.has(s.bot)) positionsByBot.set(s.bot, new Set());
      positionsByBot.get(s.bot)!.add(s.position);
    }
    for (const name of SIX) expect(positionsByBot.get(name)?.size).toBe(6);
  });

  it("a deterministic mirror is exactly zero on every set (heads-up and 6-max)", () => {
    for (const n of [2, 6]) {
      const r = runBatch({ agents: Array(n).fill("pokerev"), runSeed: 8, mode: "duplicate", from: 0, to: 2_000 });
      expect(r.slotSum.every((x) => x === 0)).toBe(true);
      expect(r.slotSumSq.every((x) => x === 0)).toBe(true);
      expect(r.positionSum.some((x) => x !== 0)).toBe(true); // seats still differ: the BB loses
    }
  });

  it("the exact-zero rule can fail: a mirror of random bots isn't zero, and neither is Rock vs Station", () => {
    // Random bots get their own coin flips each rotation, so their replays differ.
    const rnd = runBatch({ agents: ["random", "random"], runSeed: 8, mode: "duplicate", from: 0, to: 2_000 });
    expect(rnd.slotSumSq[0]).toBeGreaterThan(0);
    const rs = runBatch({ agents: ["rock", "station"], runSeed: 8, mode: "duplicate", from: 0, to: 2_000 });
    expect(rs.slotSum[0]).not.toBe(0);
    expect(rs.slotSum[0] + rs.slotSum[1]).toBe(0);
  });
});

describe("S4: rotating seats", () => {
  it("each bot moves one seat per hand, so it spends equal time in every seat", () => {
    const counts = [0, 0, 0];
    const factory = (name: AgentName): Agent => {
      const inner = createAgent(name);
      return {
        name,
        act(v, rng) {
          // Count the station's first preflop decision of each hand. The maniac always raises, so the
          // station always has a decision (no walks).
          const first = !v.history.some((a) => a.street === 0 && a.position === v.position && a.type !== "post");
          if (name === "station" && v.street === 0 && first) counts[v.position]++;
          return inner.act(v, rng);
        },
      };
    };
    runBatch({ agents: ["station", "maniac", "rock"], runSeed: 2, mode: "rotate", from: 0, to: 3_000, factory });
    expect(counts).toEqual([1_000, 1_000, 1_000]);
  });
});

describe("S4: stats", () => {
  it("win rate, CI and σ from per-unit sums", () => {
    const xs = [1, 2, 3, 4];
    const sum = xs.reduce((a, b) => a + b), sumSq = xs.reduce((a, b) => a + b * b, 0);
    const w = winRate(sum, sumSq, xs.length, 1);
    expect(w.bb100).toBe(2.5);
    expect(w.se).toBeCloseTo(Math.sqrt(5 / 3) / 2, 12);
    expect(w.ci[0]).toBeCloseTo(2.5 - 1.959964 * w.se, 5);
    expect(containsZero(w)).toBe(false);
    // Duplicate sets of 2 hands: bb/100 is per hand; σ is per √hand.
    const d = winRate(sum, sumSq, xs.length, 2);
    expect(d.bb100).toBe(1.25);
    expect(d.sigma100).toBeCloseTo(Math.sqrt(5 / 3) / Math.SQRT2 / 10, 12);
    expect(() => winRate(1, 1, 1, 1)).toThrow();
  });

  it("paired difference uses the per-unit results", () => {
    const r = runBatch({ agents: ["rock", "station"], runSeed: 3, mode: "duplicate", from: 0, to: 500, keepUnits: true });
    const p = pairedDifference(r, 0, 1);
    expect(p.bb100).toBeCloseTo((r.slotSum[0] - r.slotSum[1]) / r.hands, 9);
  });
});

describe("S4: determinism with duplicate", () => {
  it("8 worker threads give the same results, per-unit rows included and in order", async () => {
    const spec: Omit<BatchSpec, "from" | "to"> = { agents: SIX, runSeed: 77, mode: "duplicate", keepUnits: true };
    const one = runBatch({ ...spec, from: 0, to: 4_000 });
    const many = await runParallel(spec, 4_000, 8);
    expect(many.hash).toBe(one.hash);
    expect(many.slotSum).toEqual(one.slotSum);
    expect(many.counters).toEqual(one.counters);
    expect(Array.from(many.unitResults!)).toEqual(Array.from(one.unitResults!));
  });
});

describe("S4: runner", () => {
  it("runs a config end to end and applies its check", async () => {
    const c = loadConfig("e0b-rotation-mirror");
    c.hands = 4_000;
    const s = await runExperiment(c, { workers: 1, save: false });
    expect(s.tables).toHaveLength(2);
    for (const t of s.tables) {
      expect(t.check?.rule).toBe("ci-contains-zero");
      expect(t.hands).toBe(4_000);
      expect(t.slots.reduce((a, x) => a + x.bb100, 0)).toBeCloseTo(0, 9); // a mirror's slots sum to 0
      expect(t.glue.pokerev.preflop).toBeGreaterThan(0);
    }
  });
});
