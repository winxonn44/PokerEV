import type { Agent } from "../agents/types";
import { randomAgent } from "../agents/random";
import { DECK_SIZE, parseCards, type Card } from "../engine/cards";
import { playHand, playSeededHand, type HandResult } from "../engine/game";
import { refundUncalled, settlePots } from "../engine/pots";
import { Rng, handSeed } from "../engine/rng";
import { STACK } from "../engine/rules";
import type { Action, PlayerView } from "../engine/view";
import { runBatch, slices, mergeResults } from "../experiments/batch";
import { runParallel } from "../experiments/worker";

// ---------- helpers ----------

/** A deck with these hole cards (one string per position) and board; the rest in order. */
function deckFrom(holes: string[], board: string): Uint8Array {
  const top = [...holes.flatMap((h) => parseCards(h)), ...parseCards(board)];
  const rest: Card[] = [];
  for (let c = 0; c < DECK_SIZE; c++) if (!top.includes(c)) rest.push(c);
  return Uint8Array.from([...top, ...rest]);
}

type Step = [position: number, action: "fold" | "check" | "call" | number];

/** Agents that play a fixed script, checking that the right position acts at each step. */
function scripted(players: number, steps: Step[]) {
  let i = 0;
  const views: PlayerView[] = [];
  const agent: Agent = {
    name: "script",
    act(view) {
      const step = steps[i++];
      if (!step) throw new Error(`Script ran out: position ${view.position} asked to act on street ${view.street}`);
      expect(view.position, `step ${i}`).toBe(step[0]);
      views.push(view);
      const a = step[1];
      return (typeof a === "number" ? { type: "raise", to: a } : { type: a }) as Action;
    },
  };
  return {
    agents: Array<Agent>(players).fill(agent),
    views,
    done: () => expect(i, "script steps used").toBe(steps.length),
  };
}

function play(players: number, steps: Step[], holes: string[], board = "2c 7d 9h Js 3s", stacks?: number[]) {
  const s = scripted(players, steps);
  const r = playHand(s.agents, deckFrom(holes, board), new Rng(1), { stacks });
  s.done();
  return { r, views: s.views };
}

const SIX = ["As Ah", "Kd Kc", "Qh Qd", "8s 8c", "6h 5h", "4d 4c"];

// ---------- rules ----------

describe("S2: action order and blinds", () => {
  it("heads-up: the button posts the small blind, acts first preflop and last after the flop", () => {
    const { r } = play(2, [
      [0, "call"], [1, "check"],   // preflop: BTN first
      [1, "check"], [0, "check"],  // flop: BB first
      [1, "check"], [0, "check"],
      [1, "check"], [0, "check"],
    ], ["As Ah", "Kd Kc"]);
    expect(r.history.slice(0, 2)).toMatchObject([
      { position: 0, type: "post", amount: 50 },
      { position: 1, type: "post", amount: 100 },
    ]);
    expect(r.deltas).toEqual([100, -100]);
    expect(r.showdown).toBe(true);
  });

  it("6-max: everyone folds to the BB, who wins the small blind", () => {
    const { r } = play(6, [[0, "fold"], [1, "fold"], [2, "fold"], [3, "fold"], [4, "fold"]], SIX);
    expect(r.deltas).toEqual([0, 0, 0, 0, -50, 50]);
    expect(r.showdown).toBe(false);
  });

  it("6-max: limped pot gives the BB the option, then the SB acts first on the flop", () => {
    const { r, views } = play(6, [
      [0, "call"], [1, "fold"], [2, "fold"], [3, "fold"], [4, "call"], [5, "check"],
      [4, "check"], [5, "check"], [0, "check"],
      [4, "check"], [5, "check"], [0, "check"],
      [4, "check"], [5, "check"], [0, "check"],
    ], SIX);
    const bbOption = views[5];
    expect(bbOption.seat).toBe("BB");
    expect(bbOption.legal).toMatchObject({ canCheck: true, canFold: false, raises: [450, STACK] }); // 2.5 BB + 2 limpers
    expect(r.deltas).toEqual([200, 0, 0, 0, -100, -100]); // AA holds
  });
});

describe("S2: bet-size menu", () => {
  it("open 2.5 BB, 3-bet 3× in position, then only all-in; postflop half pot / pot / all-in", () => {
    const { views } = play(6, [
      [0, 250], [1, "fold"], [2, 750], [3, "fold"], [4, "fold"], [5, "fold"], [0, "call"],
      [0, 825], [2, "call"],
      [0, "check"], [2, "check"],
      [0, "check"], [2, "check"],
    ], SIX);
    expect(views[0].legal.raises).toEqual([250, STACK]); // LJ opens
    expect(views[2].legal.raises).toEqual([750, STACK]); // CO 3-bets 3×
    expect(views[5].legal.raises).toEqual([STACK]); // BB facing a 3-bet: 4-bet = all-in only
    // Flop pot = 750 + 750 + 50 + 100 = 1650.
    expect(views[7].legal).toMatchObject({ raiseKind: "bet", raises: [825, 1650, 9250] });
    expect(views[8].legal.raises).toEqual([9250]); // postflop raise = all-in only
  });

  it("SB first in raises to 3 BB; BB 3-bets 4× out of position", () => {
    expect(play(6, [[0, "fold"], [1, "fold"], [2, "fold"], [3, "fold"], [4, "fold"]], SIX).views[4].legal.raises).toEqual([300, STACK]);
    const { views } = play(6, [[0, 250], [1, "fold"], [2, "fold"], [3, "fold"], [4, "fold"], [5, "fold"]], SIX);
    expect(views[4].legal.raises).toEqual([1000, STACK]); // SB 3-bet: 4×
    expect(views[5].legal.raises).toEqual([1000, STACK]); // BB 3-bet: 4×
  });

  it("an uncalled bet comes back", () => {
    const { r, views } = play(2, [[0, "call"], [1, "check"], [1, 200], [0, "fold"]], ["As Ah", "Kd Kc"]);
    expect(views[2].legal.raises).toEqual([100, 200, 9900]); // half pot of 200 = 1 BB, pot, all-in
    expect(r.deltas).toEqual([-100, 100]);
  });
});

describe("S2: short all-ins", () => {
  it("an all-in smaller than a full raise doesn't let the raiser re-raise", () => {
    const { views } = play(3, [[0, 250], [1, "fold"], [2, 300], [0, "call"]], ["As Ah", "Kd Kc", "Qh Qd"], undefined, [10000, 10000, 300]);
    expect(views[2].legal.raises).toEqual([300]); // min raise to 400 is more than the BB has
    expect(views[3].legal).toMatchObject({ canCall: true, callAmount: 50, raises: [] });
  });

  it("a full-raise all-in reopens betting for a player who can still be called", () => {
    // 4-handed: CO opens 250, BTN calls, SB folds, BB (500 total) shoves = a full raise of 250.
    const { views } = play(4, [[0, 250], [1, "call"], [2, "fold"], [3, 500], [0, "call"], [1, "call"], [0, "check"], [1, "check"], [0, "check"], [1, "check"], [0, "check"], [1, "check"]],
      ["As Ah", "Kd Kc", "Qh Qd", "Jh Jd"], undefined, [10000, 10000, 10000, 500]);
    expect(views[4].legal.raises.length).toBeGreaterThan(0);
    const short = play(4, [[0, 250], [1, "call"], [2, "fold"], [3, 300], [0, "call"], [1, "call"], [0, "check"], [1, "check"], [0, "check"], [1, "check"], [0, "check"], [1, "check"]],
      ["As Ah", "Kd Kc", "Qh Qd", "Jh Jd"], undefined, [10000, 10000, 10000, 300]);
    expect(short.views[4].legal.raises).toEqual([]); // 50 more isn't a full raise
  });
});

describe("S2: pots", () => {
  it("three-way all-in with different stacks builds a main pot and a side pot", () => {
    const { r, views } = play(3, [[0, 1000], [1, 3000], [2, "call"]],
      ["As Ah", "Kd Kc", "Qh Qd"], "2c 7d 9h 4s 3c", [1000, 3000, 6000]);
    expect(views[2].legal.raises).toEqual([]); // nobody left who could call a raise
    // BB's extra 3000 is uncalled and comes back. Main 3×1000 → AA; side 2×2000 → KK.
    expect(r.deltas).toEqual([2000, 1000, -3000]);
  });

  it("a board that plays splits the pot", () => {
    const { r } = play(2, [[0, "call"], [1, "check"], [1, "check"], [0, "check"], [1, "check"], [0, "check"], [1, "check"], [0, "check"]],
      ["2d 3d", "4c 5c"], "As Ks Qs Js Ts");
    expect(r.deltas).toEqual([0, 0]);
  });

  it("the odd chip goes to the first winner left of the button", () => {
    // 251 chips, positions 0 and 1 tie, 2 folded. Odd-chip order starts at position 1.
    expect(settlePots([100, 100, 51], [false, false, true], [7, 7, -1], [1, 2, 0])).toEqual([125, 126, 0]);
    expect(settlePots([100, 100, 51], [false, false, true], [7, 7, -1], [0, 1, 2])).toEqual([126, 125, 0]);
  });

  it("refunds only the unmatched part of the top bet", () => {
    const c = [1000, 3000, 6000];
    expect(refundUncalled(c)).toEqual([2, 3000]);
    expect(c).toEqual([1000, 3000, 3000]);
    expect(refundUncalled([100, 100])).toBeNull();
  });

  it("a tied side pot splits among only the players in it", () => {
    // Short stack (pos 0) has the best hand; 1 and 2 tie for the side pot.
    expect(settlePots([200, 500, 500], [false, false, false], [9, 5, 5], [0, 1, 2])).toEqual([600, 300, 300]);
  });
});

// ---------- whole-engine properties ----------

describe("S2: engine properties", () => {
  it("conserves chips over 1M random-bot hands at every table size, and nobody loses more than their stack", () => {
    let hands = 0;
    for (let n = 2; n <= 9; n++) {
      const agents = Array<Agent>(n).fill(randomAgent);
      for (let i = 0; i < 125_000; i++) {
        const r = playSeededHand(agents, handSeed(n, i)); // throws if chips aren't conserved
        for (const d of r.deltas) expect(d >= -STACK).toBe(true);
        hands++;
      }
    }
    expect(hands).toBe(1_000_000);
  });

  it("conserves chips with random short stacks too (exercises side pots and short all-ins)", () => {
    const rng = new Rng(3);
    for (let i = 0; i < 100_000; i++) {
      const n = 2 + rng.int(8);
      const stacks = Array.from({ length: n }, () => 101 + rng.int(20_000));
      const deck = rng.shuffle(Uint8Array.from({ length: 52 }, (_, k) => k));
      const r = playHand(Array<Agent>(n).fill(randomAgent), deck, new Rng(i), { stacks });
      r.deltas.forEach((d, p) => expect(d >= -stacks[p]).toBe(true));
    }
  });

  it("no PlayerView ever shows another seat's cards or an undealt board card", () => {
    const KEYS = ["bets", "bigBlind", "board", "currentBet", "folded", "history", "hole", "legal", "players", "position", "pot", "seat", "seats", "stacks", "street", "toCall"];
    const HISTORY_KEYS = ["allIn", "amount", "position", "street", "to", "type"];
    const BOARD_LEN = [0, 3, 4, 5];
    let views: PlayerView[] = [];
    const spy: Agent = { name: "spy", act: (v, rng) => (views.push(v), randomAgent.act(v, rng)) };
    for (let n = 2; n <= 9; n++) {
      for (let i = 0; i < 2_000; i++) {
        views = [];
        const r: HandResult = playSeededHand(Array<Agent>(n).fill(spy), handSeed(99, n * 10_000 + i));
        for (const v of views) {
          expect(Object.keys(v).sort()).toEqual(KEYS);
          expect(v.hole).toEqual(r.holes[v.position]);
          expect(v.board).toEqual(r.board.slice(0, BOARD_LEN[v.street]));
          for (const h of v.history) expect(Object.keys(h).sort()).toEqual(HISTORY_KEYS);
        }
      }
    }
  });

  it("raise wars end: bots that always make the smallest raise still finish every hand", () => {
    const minRaiser: Agent = {
      name: "min-raiser",
      act: (v) => (v.legal.raises.length ? { type: "raise", to: v.legal.raises[0] } : v.legal.canCheck ? { type: "check" } : { type: "call" }),
    };
    for (let i = 0; i < 5_000; i++) playSeededHand(Array<Agent>(9).fill(minRaiser), handSeed(5, i));
  });

  it("rejects an illegal action", () => {
    const bad: Agent = { name: "bad", act: () => ({ type: "raise", to: 123 }) };
    expect(() => playSeededHand([bad, bad], 1)).toThrow(/illegal action/);
  });
});

describe("S2: determinism", () => {
  const spec = { agents: ["random", "random", "random", "random", "random", "random"] as const, runSeed: 20261124 };
  const HANDS = 40_000;
  const whole = runBatch({ ...spec, agents: [...spec.agents], from: 0, to: HANDS });

  it("same seed → same results; different seed → different results", () => {
    expect(runBatch({ ...spec, agents: [...spec.agents], from: 0, to: 1_000 }).hash).toBe(runBatch({ ...spec, agents: [...spec.agents], from: 0, to: 1_000 }).hash);
    expect(runBatch({ ...spec, agents: [...spec.agents], runSeed: 1, from: 0, to: 1_000 }).hash).not.toBe(runBatch({ ...spec, agents: [...spec.agents], from: 0, to: 1_000 }).hash);
    expect(whole.deltaSum.reduce((a, b) => a + b, 0)).toBe(0);
  });

  it("1, 2 or 8 slices played in reverse order give identical results", () => {
    for (const parts of [1, 2, 8]) {
      const merged = mergeResults(slices(HANDS, parts).reverse().map(([from, to]) => runBatch({ ...spec, agents: [...spec.agents], from, to })));
      expect(merged).toEqual(whole);
    }
  });

  it("2 and 8 worker threads give identical results", async () => {
    for (const workers of [2, 8]) expect(await runParallel({ ...spec, agents: [...spec.agents] }, HANDS, workers)).toEqual(whole);
  });
});
