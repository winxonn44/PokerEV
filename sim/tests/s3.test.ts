import { CHARTS } from "../../src/charts";
import { ALL_HANDS, isPair, isSuited, type Hand } from "../../src/poker/hands";
import { decide } from "../../src/poker/decide";
import { seatsFor, type Seat } from "../../src/poker/seats";
import { createAgent } from "../agents";
import { betAtLeast, giveUp, jam, passive, raiseMenu } from "../agents/actions";
import { RANKED, percentOf, topPercent } from "../agents/handRank169";
import { createPokerEV } from "../agents/pokerev";
import { classify, sharedPostflop } from "../agents/postflop";
import { CALL_3BET, JAM } from "../agents/preflop";
import { ROCK_RANGE } from "../agents/rock";
import type { Agent } from "../agents/types";
import { DECK_SIZE, RANK_CHARS, makeCard, parseCards, type Card } from "../engine/cards";
import { playHand } from "../engine/game";
import { Rng } from "../engine/rng";
import type { LegalActions } from "../engine/rules";
import type { Action, PlayerView } from "../engine/view";
import { runBatch } from "../experiments/batch";
import type { AgentName } from "../experiments/config";

// ---------- helpers ----------

/** One concrete combo of a hand class: AKs → As Ks, AKo → As Kh, AA → As Ah. */
function comboFor(hand: Hand): [Card, Card] {
  const a = RANK_CHARS.indexOf(hand[0]), b = RANK_CHARS.indexOf(hand[1]);
  return [makeCard(a, 0), makeCard(b, isSuited(hand) ? 0 : 1)];
}

type Intent = "fold" | "check" | "call" | "raise" | "jam";
const INTENT: Record<Intent, (v: PlayerView) => Action> = {
  fold: giveUp, check: (v) => (v.legal.canCheck ? { type: "check" } : giveUp(v)), call: passive, raise: raiseMenu, jam,
};

/**
 * Deals `hand` to position `me`, seats `bot` there, and plays everyone else from `script`
 * (one intent per decision, then fold/check). Returns every preflop decision the bot made.
 */
function runSpot(players: number, me: number, hand: Hand, script: Record<number, Intent[]> = {}, bot: Agent = createPokerEV()) {
  const mine = comboFor(hand);
  const rest: Card[] = [];
  for (let c = 0; c < DECK_SIZE; c++) if (!mine.includes(c)) rest.push(c);
  const deck = new Uint8Array(DECK_SIZE);
  let k = 0;
  for (let p = 0; p < players; p++) {
    if (p === me) { deck[2 * p] = mine[0]; deck[2 * p + 1] = mine[1]; }
    else { deck[2 * p] = rest[k++]; deck[2 * p + 1] = rest[k++]; }
  }
  for (let i = 2 * players; i < DECK_SIZE; i++) deck[i] = rest[k++];

  const decisions: { view: PlayerView; action: Action }[] = [];
  const queues = new Map(Object.entries(script).map(([p, q]) => [Number(p), [...q]]));
  const agents: Agent[] = Array.from({ length: players }, (_, p) =>
    p === me
      ? { name: "me", act: (v, rng) => { const a = bot.act(v, rng); if (v.street === 0) decisions.push({ view: v, action: a }); return a; } }
      : { name: "script", act: (v) => INTENT[queues.get(p)?.shift() ?? "fold"](v) },
  );
  playHand(agents, deck, new Rng(1));
  return { decisions, first: decisions[0], bot };
}

const posOf = (players: number, seat: Seat) => seatsFor(players).indexOf(seat);

// ---------- hand ranking ----------

describe("S3: hand ranking", () => {
  it("orders all 169 hands, AA first and 32o last", () => {
    expect(new Set(RANKED)).toEqual(new Set(ALL_HANDS));
    expect(RANKED.slice(0, 3)).toEqual(["AA", "KK", "QQ"]);
    expect(RANKED[168]).toBe("32o");
  });

  it("top X% sets are measured in combos, like the app's charts", () => {
    expect(Math.abs(percentOf(ROCK_RANGE) - 10)).toBeLessThan(0.5);
    expect(percentOf(topPercent(100))).toBe(100);
    expect(topPercent(0).size).toBe(0);
    expect(ROCK_RANGE.has("AA") && ROCK_RANGE.has("AKo") && !ROCK_RANGE.has("72o")).toBe(true);
  });
});

// ---------- PokerEV adapter ----------

describe("S3: PokerEV adapter", () => {
  it("matches decide() on every spot the app answers: 2–9 players × seat × raiser × 169 hands", () => {
    let checked = 0;
    for (let n = 2; n <= 9; n++) {
      const seats = seatsFor(n);
      seats.forEach((seat, me) => {
        const raisers: (number | null)[] = [null, ...seats.slice(0, me).map((_, i) => i)];
        for (const raiser of raisers) {
          if (raiser === null && seat === "BB") continue; // a walk: the BB never acts
          for (const hand of ALL_HANDS) {
            const script = raiser === null ? {} : { [raiser]: ["raise" as Intent] };
            const { first } = runSpot(n, me, hand, script);
            const d = decide({ players: n, seat, raisedBy: raiser === null ? undefined : seats[raiser] }, hand);
            if (d.kind !== "action") throw new Error("unexpected walk");
            const want = d.action === "raise" ? { type: "raise", to: first.view.legal.raises[0] } : { type: d.action };
            if (JSON.stringify(first.action) !== JSON.stringify(want))
              expect(`${n}p ${seat} vs ${raiser === null ? "-" : seats[raiser]} ${hand}: ${JSON.stringify(first.action)}`).toBe(JSON.stringify(want));
            checked++;
          }
        }
      });
    }
    expect(checked).toBe(156 * 169);
  });

  it("uses the menu sizes the app's reasons describe", () => {
    expect(runSpot(6, posOf(6, "CO"), "AA").first.action).toEqual({ type: "raise", to: 250 }); // open 2.5 BB
    expect(runSpot(6, posOf(6, "SB"), "AA").first.action).toEqual({ type: "raise", to: 300 }); // SB 3 BB
    expect(runSpot(6, posOf(6, "BTN"), "AA", { 0: ["raise"] }).first.action).toEqual({ type: "raise", to: 750 }); // 3× IP
    expect(runSpot(6, posOf(6, "BB"), "AA", { 0: ["raise"] }).first.action).toEqual({ type: "raise", to: 1000 }); // 4× OOP
  });
});

// ---------- glue ----------

describe("S3: glue rules", () => {
  it("the glue lists are frozen (change them only with a new version and a log entry)", () => {
    expect([...JAM].sort()).toEqual(["AA", "AKo", "AKs", "KK", "QQ"]);
    expect([...CALL_3BET].sort()).toEqual(["AJs", "AQs", "JJ", "KQs", "TT"]);
  });

  const LJ = 0, CO = 2, BTN = 3, SB = 4, BB = 5;
  const sourceOf = (r: ReturnType<typeof runSpot>, i: number) => {
    const counts = r.bot.counters!;
    return Object.keys(counts).filter((k) => k !== "postflop")[i];
  };

  it("vs-3bet: after opening, jam QQ+/AK, call JJ–TT/AQs/AJs/KQs, fold the rest", () => {
    const at = (hand: Hand) => runSpot(6, LJ, hand, { [BTN]: ["raise", "fold"] }).decisions[1];
    expect(at("QQ").action).toEqual({ type: "raise", to: STACK_ALL_IN });
    expect(at("JJ").action).toEqual({ type: "call" });
    const foldHand = [...CHARTS["open/LJ"].raise].find((h) => !JAM.has(h) && !CALL_3BET.has(h))!;
    expect(at(foldHand).action).toEqual({ type: "fold" });
    const r = runSpot(6, LJ, "JJ", { [BTN]: ["raise"] });
    expect(r.bot.counters).toMatchObject({ "chart:open": 1, "glue:vs-3bet": 1 });
  });

  it("limpers: CO uses the HJ chart, and raises 1 BB more per limper", () => {
    const loose = [...CHARTS["open/CO"].raise].find((h) => !CHARTS["open/HJ"].raise.has(h))!;
    const tight = [...CHARTS["open/HJ"].raise].find((h) => h.length === 3)!;
    expect(runSpot(6, CO, loose, { [LJ]: ["call"] }).first.action).toEqual({ type: "fold" });
    const r = runSpot(6, CO, tight, { [LJ]: ["call"] });
    expect(r.first.action).toEqual({ type: "raise", to: 350 });
    expect(sourceOf(r, 0)).toBe("glue:limpers");
  });

  it("limpers: the SB uses the CO chart (the BTN chart is wider than the SB's)", () => {
    const btnOnly = [...CHARTS["open/BTN"].raise].find((h) => !CHARTS["open/CO"].raise.has(h) && CHARTS["open/SB"].raise.has(h))!;
    expect(runSpot(6, SB, btnOnly, { [BTN]: ["call"] }).first.action).toEqual({ type: "fold" });
  });

  it("BB facing a limp: raise the BB-vs-SB raise list, check the rest", () => {
    const raiseHand = [...CHARTS["vs/bb_sb"].raise][0];
    const r = runSpot(6, BB, raiseHand, { [SB]: ["call"] });
    expect(r.first.action.type).toBe("raise");
    expect(sourceOf(r, 0)).toBe("glue:bb-vs-limp");
    expect(runSpot(6, BB, "72o", { [SB]: ["call"] }).first.action).toEqual({ type: "check" });
  });

  it("raise plus callers: call only pairs and suited aces from the call list", () => {
    // LJ opens, CO calls, BTN to act: chart vs/ip_early.
    const calls = [...CHARTS["vs/ip_early"].call];
    const pair = calls.find((h) => isPair(h))!;
    const other = calls.find((h) => !isPair(h) && !(h[0] === "A" && h[2] === "s"))!;
    expect(runSpot(6, BTN, pair, { [LJ]: ["raise"], [CO]: ["call"] }).first.action).toEqual({ type: "call" });
    expect(runSpot(6, BTN, other, { [LJ]: ["raise"], [CO]: ["call"] }).first.action).toEqual({ type: "fold" });
    expect(runSpot(6, BTN, "AA", { [LJ]: ["raise"], [CO]: ["call"] }).first.action.type).toBe("raise");
  });

  it("cold 3-bet: jam QQ+/AK, fold everything else", () => {
    expect(runSpot(6, BTN, "KK", { [LJ]: ["raise"], [CO]: ["raise"] }).first.action).toEqual({ type: "raise", to: STACK_ALL_IN });
    expect(runSpot(6, BTN, "AQs", { [LJ]: ["raise"], [CO]: ["raise"] }).first.action).toEqual({ type: "fold" });
  });

  it("after calling, a squeeze behind: jam QQ+/AK, fold the rest", () => {
    const callHand = [...CHARTS["vs/ip_early"].call].find((h) => !JAM.has(h))!;
    const r = runSpot(6, CO, callHand, { [LJ]: ["raise", "fold"], [BTN]: ["raise"] });
    expect(r.decisions.map((d) => d.action.type)).toEqual(["call", "fold"]);
    expect(r.bot.counters).toMatchObject({ "glue:after-calling": 1 });
  });
});

const STACK_ALL_IN = 10_000;

// ---------- shared postflop rule ----------

describe("S3: shared postflop rule", () => {
  const c = (s: string) => parseCards(s) as [Card, Card];
  it.each([
    ["7h 7d", "7s Kc 2d", "strong"], // set
    ["Ah 2d", "9s 9c 9d", "weak"], // the trips are the board's
    ["Kh Qd", "Ks 7c 2d", "medium"], // top pair
    ["Ah Ad", "Ks 7c 2d", "medium"], // overpair
    ["Qh Jd", "Ks Qc 2d", "weak"], // second pair
    ["Ah 5h", "Kh 9h 2c", "draw"], // flush draw
    ["8h 7d", "6s 5c Kd", "draw"], // open-ended
    ["8h 6d", "5s 4c Kd", "weak"], // gutshot
    ["Ah Qd", "Ks Jc 2d", "weak"], // JQKA needs a T only: one-ended
    ["As 3d", "Kh Kc 7s 7d", "weak"], // board two pair, I have a kicker
    ["Ah Kd", "Qs Jc Tc 2h 3s", "strong"], // straight
  ])("%s on %s → %s", (hole, board, want) => {
    expect(classify(c(hole), parseCards(board))).toBe(want);
  });

  type ViewPatch = Omit<Partial<PlayerView>, "legal"> & { legal: Partial<LegalActions> };
  function view(p: ViewPatch): PlayerView {
    return {
      players: 2, position: 0, seat: "BTN", seats: ["BTN", "BB"], street: 1,
      hole: c("Ah Kd"), board: parseCards("Ks 7c 2d"), pot: 600, toCall: 0, currentBet: 0,
      stacks: [9700, 9700], bets: [0, 0], folded: [false, false], history: [], bigBlind: 100,
      ...p,
      legal: { canFold: false, canCheck: true, canCall: false, callAmount: 0, raises: [300, 600, 9700], raiseKind: "bet", ...p.legal },
    };
  }
  const facing = (bet: number, pot: number, bets = 1): ViewPatch => ({
    toCall: bet, currentBet: bet, pot,
    history: Array.from({ length: bets }, () => ({ street: 1 as const, position: 1, type: "bet" as const, amount: bet, to: bet, allIn: false })),
    legal: { canFold: true, canCheck: false, canCall: true, callAmount: bet, raises: [9700], raiseKind: "raise" },
  });

  it("strong: bets the pot, raises all-in facing a bet", () => {
    expect(sharedPostflop(view({ hole: c("7h 7d"), board: parseCards("7s Kc 2d"), legal: {} }))).toEqual({ type: "raise", to: 600 });
    expect(sharedPostflop(view({ hole: c("7h 7d"), board: parseCards("7s Kc 2d"), ...facing(300, 900) }))).toEqual({ type: "raise", to: 9700 });
  });

  it("medium: bets half pot, calls one bet, folds to a raise", () => {
    expect(sharedPostflop(view({ legal: {} }))).toEqual({ type: "raise", to: 300 });
    expect(sharedPostflop(view(facing(300, 900)))).toEqual({ type: "call" });
    expect(sharedPostflop(view(facing(900, 1800, 2)))).toEqual({ type: "fold" });
  });

  it("draw: checks, calls a half-pot bet, folds to a pot-size bet", () => {
    const d = { hole: c("Ah 5h"), board: parseCards("Kh 9h 2c") };
    expect(sharedPostflop(view({ ...d, legal: {} }))).toEqual({ type: "check" });
    expect(sharedPostflop(view({ ...d, ...facing(300, 900) }))).toEqual({ type: "call" }); // 300 ≤ 900/3
    expect(sharedPostflop(view({ ...d, ...facing(600, 1200) }))).toEqual({ type: "fold" });
  });

  it("weak: c-bets the flop as the preflop raiser, otherwise checks or folds", () => {
    const w = { hole: c("Qh Jd"), board: parseCards("Ks 8c 2d") };
    const raisedPre = [{ street: 0 as const, position: 0, type: "raise" as const, amount: 250, to: 250, allIn: false }];
    expect(sharedPostflop(view({ ...w, history: raisedPre, legal: {} }))).toEqual({ type: "raise", to: 300 });
    expect(sharedPostflop(view({ ...w, legal: {} }))).toEqual({ type: "check" });
    expect(sharedPostflop(view({ ...w, street: 2, board: parseCards("Ks 8c 2d 4h"), history: raisedPre, legal: {} }))).toEqual({ type: "check" });
    expect(sharedPostflop(view({ ...w, ...facing(300, 900) }))).toEqual({ type: "fold" });
  });

  it("betAtLeast picks the smallest size that reaches the target", () => {
    expect(betAtLeast(view({ legal: {} }), 450)).toEqual({ type: "raise", to: 600 });
    expect(betAtLeast(view({ legal: {} }), 99_999)).toEqual({ type: "raise", to: 9700 });
  });
});

// ---------- bot profiles ----------

describe("S3: bot profiles (6-max, 100k hands of six copies)", () => {
  const profile = (name: AgentName) => {
    const r = runBatch({ agents: Array(6).fill(name), runSeed: 20261127, from: 0, to: 100_000 });
    const n = r.hands * 6;
    return { vpip: (100 * r.vpip.reduce((a, b) => a + b, 0)) / n, pfr: (100 * r.pfr.reduce((a, b) => a + b, 0)) / n, r };
  };

  it("bands set in the plan before building: Rock VPIP ≈ 10%, Station PFR = 0", () => {
    const rock = profile("rock");
    expect(rock.vpip).toBeGreaterThan(8);
    expect(rock.vpip).toBeLessThan(11);
    const station = profile("station");
    expect(station.pfr).toBe(0);
    expect(station.vpip).toBeCloseTo((5 / 6) * 100, 5); // everyone limps; the BB checks
  });

  it("measured baselines (regression guards, not predictions)", () => {
    const m = profile("maniac");
    expect(m.vpip).toBe(100);
    expect(m.pfr).toBeCloseTo(50, 5); // open, 3-bet, jam: then nobody left may raise
    const ev = profile("pokerev");
    expect(ev.vpip).toBeGreaterThan(21);
    expect(ev.vpip).toBeLessThan(27);
    expect(ev.pfr).toBeGreaterThan(15);
    expect(ev.pfr).toBeLessThan(20);
    const tx = profile("topx");
    expect(tx.vpip).toBeGreaterThan(22);
    expect(tx.vpip).toBeLessThan(28);
  });

  it("PokerEV in the first seat opens exactly its LJ chart's share of hands", () => {
    const ev = profile("pokerev");
    const ljShare = (100 * ev.r.pfr[0]) / ev.r.hands;
    expect(Math.abs(ljShare - percentOf(CHARTS["open/LJ"].raise))).toBeLessThan(0.4); // ~3.2σ at 100k hands
  });

  it("every bot finishes hands against every other bot", () => {
    const names: AgentName[] = ["pokerev", "topx", "rock", "station", "maniac", "random"];
    const r = runBatch({ agents: names, runSeed: 1, from: 0, to: 20_000 });
    expect(r.deltaSum.reduce((a, b) => a + b, 0)).toBe(0);
    expect(createAgent("pokerev")).not.toBe(createAgent("pokerev")); // fresh counters per run
  });
});
