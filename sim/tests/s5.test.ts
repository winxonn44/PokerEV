import { createAgent } from "../agents";
import { runBatch, type BatchSpec } from "../experiments/batch";
import { validateConfig } from "../experiments/config";
import { scaledDifference, slotWinRate } from "../experiments/stats";
import { runParallel } from "../experiments/worker";

const E3_TABLE = ["pokerev", "topx", "pokerev", "topx", "pokerev", "topx"] as const;

describe("S5: paired comparison (E3)", () => {
  const spec: Omit<BatchSpec, "from" | "to"> = {
    agents: [...E3_TABLE], runSeed: 5, mode: "duplicate", compare: ["pokerev", "topx"], topx: { open: 31.37 },
  };
  const r = runBatch({ ...spec, from: 0, to: 3_000 });
  const c = r.compare!;

  it("overall A − B equals the difference of the two bots' average win rates", () => {
    const avg = (name: string) => {
      const slots = E3_TABLE.map((a, i) => (a === name ? i : -1)).filter((i) => i >= 0);
      return slots.reduce((s, i) => s + slotWinRate(r, i).bb100, 0) / slots.length;
    };
    const overall = scaledDifference(c.allSum, c.allSumSq, r.units, c.allDivisor).bb100;
    expect(overall).toBeCloseTo(avg("pokerev") - avg("topx"), 9);
  });

  it("the seat differences average to the overall difference", () => {
    const seats = c.seatSum.map((s, p) => scaledDifference(s, c.seatSumSq[p], r.units, c.seatDivisor[p]).bb100);
    const overall = scaledDifference(c.allSum, c.allSumSq, r.units, c.allDivisor).bb100;
    expect(seats.reduce((a, b) => a + b, 0) / seats.length).toBeCloseTo(overall, 9);
  });

  it("is exact and identical across worker threads", async () => {
    const many = await runParallel(spec, 3_000, 4);
    expect(many.compare).toEqual(c);
    expect(Number.isSafeInteger(c.allSumSq)).toBe(true);
  });

  it("refuses a comparison without duplicate dealing", () => {
    expect(() => runBatch({ ...spec, mode: "rotate", from: 0, to: 10 })).toThrow(/duplicate/);
  });
});

describe("S5: Top-X% settings", () => {
  it("the open size changes how many hands Top-X% plays", () => {
    const vpip = (open: number) => {
      const r = runBatch({ agents: Array(6).fill("topx"), runSeed: 1, mode: "rotate", from: 0, to: 20_000, topx: { open } });
      return r.vpip.reduce((a, b) => a + b, 0);
    };
    expect(vpip(15)).toBeLessThan(vpip(40));
    expect(createAgent("topx", { topx: { open: 10 } })).not.toBe(createAgent("topx"));
  });

  it("config checks topx and compare", () => {
    const base = { id: "x", description: "", hypothesis: "h", hands: 10, seed: 1, tables: [{ players: 2, agents: ["pokerev", "topx"] }] };
    expect(() => validateConfig({ ...base, duplicate: true, topx: { open: 31.37 }, compare: ["pokerev", "topx"] })).not.toThrow();
    expect(() => validateConfig({ ...base, duplicate: true, topx: { open: 120, wide: 1 } })).toThrow(/topx\.open[\s\S]*unknown setting "wide"/);
    expect(() => validateConfig({ ...base, duplicate: false, compare: ["pokerev", "topx"] })).toThrow(/needs duplicate/);
    expect(() => validateConfig({ ...base, duplicate: true, compare: ["pokerev", "rock"] })).toThrow(/must seat both/);
  });
});

describe("S5: hands won", () => {
  it("counts hands where each bot won chips; a split pot counts for nobody", () => {
    const r = runBatch({ agents: ["pokerev", "station"], runSeed: 2, mode: "duplicate", from: 0, to: 5_000 });
    expect(r.won[0] + r.won[1]).toBeLessThanOrEqual(r.hands);
    expect(r.won[0] + r.won[1]).toBeGreaterThan(r.hands * 0.95); // splits are rare heads-up
  });
});
