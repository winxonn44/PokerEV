import { CHARTS } from "../../src/charts";
import { percentOf, topPercent } from "../agents/handRank169";
import { checkedToLast, classify, myPair, postflopRule, sharedPostflop } from "../agents/postflop";
import { MIXES, PARTS, mixedRanges } from "../agents/mixed";
import { createAgent } from "../agents";
import type { PostflopStyle } from "../agents/postflop";
import { parseCards } from "../engine/cards";
import { HAND_KINDS, handKind } from "../tools/handKinds";
import { RANKED } from "../agents/handRank169";
import type { PlayerView } from "../engine/view";
import { runBatch } from "../experiments/batch";
import { listConfigs, loadConfig, validateConfig } from "../experiments/config";
import { runParallel } from "../experiments/worker";

/** Plays 6-max self-play hands and hands every postflop view to `look`. */
function eachPostflopView(style: PostflopStyle, hands: number, look: (v: PlayerView) => void) {
  runBatch({
    agents: Array(6).fill("pokerev"), runSeed: 6, mode: "rotate", from: 0, to: hands,
    factory: (name) => {
      const bot = createAgent(name, { postflop: style });
      return { name, act: (v, rng) => { if (v.street > 0) look(v); return bot.act(v, rng); } };
    },
  });
}

describe("S6: postflop rules that use position", () => {
  it("differ from the shared rule only where they say they do", () => {
    const [stab, position] = [postflopRule("stab"), postflopRule("position")];
    const seen = { stab: 0, noCbet: 0, same: 0 };
    eachPostflopView("position", 20_000, (v) => {
      const base = sharedPostflop(v), s = stab(v), p = position(v);
      const made = classify(v.hole, v.board);
      const bluffable = v.toCall === 0 && (made === "weak" || made === "draw");
      const last = checkedToLast(v);
      if (!bluffable) {
        expect([s, p]).toEqual([base, base]);
        seen.same++;
      } else if (last) {
        const bet = v.history.some((r) => r.street > 0 && r.position === v.position && r.type !== "check" && r.type !== "call");
        expect(s.type).toBe(v.street < 3 && !bet ? "raise" : "check");
        expect(p).toEqual(s);
        if (s.type === "raise") seen.stab++;
      } else {
        expect(s).toEqual(base);
        expect(p.type).toBe("check");
        if (base.type === "raise") seen.noCbet++;
      }
    });
    for (const k of Object.values(seen)) expect(k).toBeGreaterThan(100);
  });

  it("checkedToLast agrees with the seat order after the flop", () => {
    let last = 0;
    eachPostflopView("stab", 10_000, (v) => {
      if (v.toCall > 0) return expect(checkedToLast(v)).toBe(false);
      const order = (p: number) => (p + 2) % 6; // SB 0, BB 1, LJ 2 … BTN 5
      const behind = v.seats.some((_, q) => order(q) > order(v.position) && !v.folded[q] && v.stacks[q] > 0);
      expect(checkedToLast(v)).toBe(!behind);
      if (!behind) last++;
    });
    expect(last).toBeGreaterThan(100);
  });

  it("change nothing before the flop", () => {
    const run = (postflop: "shared" | "position") => runBatch({ agents: ["pokerev", "topx", "topxseat", "pokerev", "topx", "topxseat"], runSeed: 3, mode: "rotate", from: 0, to: 5_000, postflop });
    const [a, b] = [run("shared"), run("position")];
    expect(b.vpip).toEqual(a.vpip);
    expect(b.pfr).toEqual(a.pfr);
    expect(b.hash).not.toBe(a.hash);
  });

  it("reach worker threads", async () => {
    const spec = { agents: Array(6).fill("pokerev"), runSeed: 4, mode: "rotate" as const, postflop: "position" as const };
    expect((await runParallel(spec, 2_000, 2)).hash).toBe(runBatch({ ...spec, from: 0, to: 2_000 }).hash);
  });
});

describe("S6: bots that mix chart hands and Top-X%'s order", () => {
  it.each(Object.entries(MIXES))("%s keeps every chart's size, to within one hand", (_, parts) => {
    for (const chart of Object.values(CHARTS)) {
      const r = mixedRanges(parts)(chart);
      expect(Math.abs(percentOf(r.raise) - percentOf(chart.raise))).toBeLessThan(0.5);
      expect(Math.abs(percentOf(r.call) - percentOf(chart.call))).toBeLessThan(1);
      for (const h of r.call) expect(r.raise.has(h)).toBe(false);
    }
  });
});

describe("S6: pair-calling rules (E7)", () => {
  it.each(["pocketpairs", "anypair"] as const)("%s only turns folds into calls, once per hand, with the right pairs", (style) => {
    const rule = postflopRule(style);
    let calls = 0;
    eachPostflopView(style, 40_000, (v) => {
      const base = sharedPostflop(v), a = rule(v);
      const bets = v.history.filter((r) => r.street === v.street && (r.type === "bet" || r.type === "raise")).length;
      const called = v.history.some((r) => r.street > 0 && r.position === v.position && r.type === "call");
      const pair = myPair(v);
      const should = base.type === "fold" && bets === 1 && !called && (pair === "pocket" || (pair === "board" && style === "anypair"));
      expect(a).toEqual(should ? { type: "call" } : base);
      if (should) calls++;
    });
    expect(calls).toBeGreaterThan(100);
  });

  it("myPair tells a pocket pair, a paired hole card and a board pair apart", () => {
    const pair = (hole: string, board: string) => myPair({ hole: parseCards(hole), board: parseCards(board) } as unknown as PlayerView);
    expect(pair("8s8h", "KdQc2s")).toBe("pocket");
    expect(pair("As8h", "Kd8c2s")).toBe("board");
    expect(pair("AsJh", "KdKc2s")).toBe(null);
    expect(pair("8s8h", "KdKc2s")).toBe(null); // two pair: already strong
  });

  it("every hand is in one kind", () => {
    const n = (k: string) => RANKED.filter((h) => handKind(h) === k).length;
    expect(HAND_KINDS.map(n)).toEqual([5, 4, 4, 12, 12, 66, 66]);
  });
});

describe("S6: mix endpoints", () => {
  it("all parts from the charts is PokerEV; none is the top of the order", () => {
    for (const chart of Object.values(CHARTS)) {
      const all = mixedRanges(PARTS)(chart);
      expect([new Set(all.raise), new Set(all.call)]).toEqual([new Set(chart.raise), new Set(chart.call)]);
      const none = mixedRanges([])(chart);
      expect([...none.raise, ...none.call].sort()).toEqual([...topPercent(percentOf(chart.raise) + percentOf(chart.call))].sort());
    }
  });

  it("changes only the part it names", () => {
    const differs = (parts: readonly (typeof PARTS)[number][], pick: "raise" | "call", prefix: string) =>
      Object.values(CHARTS).some((c) => c.id.startsWith(prefix) && [...mixedRanges(parts)(c)[pick]].sort().join() !== [...mixedRanges([])(c)[pick]].sort().join());
    expect(differs(["open"], "raise", "open/")).toBe(true);
    expect(differs(["open"], "raise", "vs/")).toBe(false);
    expect(differs(["open"], "call", "vs/")).toBe(false);
    expect(differs(["threeBet"], "raise", "open/")).toBe(false);
    expect(differs(["threeBet"], "raise", "vs/")).toBe(true);
    expect(differs(["call"], "raise", "")).toBe(false);
    expect(differs(["call"], "call", "vs/")).toBe(true);
  });
});

describe("S6: config", () => {
  it("every experiment that seats Top-X% uses its calibrated open size", () => {
    for (const id of listConfigs()) {
      const c = loadConfig(id);
      if (/^e[3-9]/.test(id) && c.tables.some((t) => t.agents.includes("topx"))) expect([id, c.topx?.open]).toEqual([id, 31.37]);
    }
  });

  it("lets a table choose its own comparison", () => {
    const c = loadConfig("e6-hands");
    expect(c.tables).toHaveLength(7);
    const bad = { ...c, tables: [{ ...c.tables[0], compare: ["pokerev", "rock"] }] };
    expect(() => validateConfig(bad)).toThrow(/two different bots at that table/);
    expect(() => validateConfig({ ...c, duplicate: false })).toThrow(/needs duplicate/);
  });

  it("checks postflop and sameDecks", () => {
    const base = { id: "x", description: "", hypothesis: "h", hands: 10, seed: 1, duplicate: true };
    const table = (agents: string[], postflop: string) => ({ ...base, tables: [{ players: 2, agents, postflop }] });
    expect(() => validateConfig({ ...table(["pokerev", "topxseat"], "stab"), sameDecks: true })).not.toThrow();
    expect(() => validateConfig(table(["pokerev", "topx"], "wild"))).toThrow(/postflop must be one of/);
    expect(() => validateConfig(table(["pokerev", "rock"], "stab"))).toThrow(/only works with/);
    expect(() => validateConfig({ ...table(["pokerev", "topx"], "stab"), sameDecks: 1 })).toThrow(/sameDecks/);
  });

  it("E5 seats the same decks at all three rules", () => {
    for (const id of ["e5-seats", "e5a-postflop", "e5b-widths", "e5c-hands"]) {
      const c = loadConfig(id);
      expect(c.sameDecks).toBe(true);
      expect(c.tables.map((t) => t.postflop)).toEqual(["shared", "stab", "position"]);
    }
  });
});
