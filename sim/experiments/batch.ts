/**
 * Plays a numbered range of units and sums the results. Unit u always uses handSeed(runSeed, u), so a
 * run split into any number of slices, played in any order, gives exactly the same totals and hash.
 *
 * Bots are "slots": spec.agents[i] is slot i. How slots map to seats depends on the mode:
 *   fixed      unit = 1 hand; slot i always sits in position i.
 *   rotate     unit = 1 hand, a fresh deck each time; in hand u slot i sits in position (i + u) mod n,
 *              so every bot spends equal time in every seat.
 *   duplicate  unit = 1 deck played n times; in rotation k slot i sits in position (i + k) mod n.
 *              Cards belong to positions, so every slot plays every seat's cards exactly once.
 *              That cancels card luck: what's left is decisions (EXPERIMENT_PLAN §4).
 */
import { createAgent } from "../agents";
import type { TopXOptions } from "../agents/topx";
import type { PostflopStyle } from "../agents/postflop";
import type { Agent } from "../agents/types";
import { newDeck } from "../engine/cards";
import { playHand, type HandResult } from "../engine/game";
import { Rng, handSeed, mix32 } from "../engine/rng";
import type { AgentName } from "./config";

export type Mode = "fixed" | "rotate" | "duplicate";

export interface BatchSpec {
  /** One bot per slot. */
  agents: AgentName[];
  runSeed: number;
  mode?: Mode;
  /** Units [from, to). */
  from: number;
  to: number;
  /** Also return every unit's per-slot result (for bootstrap CIs in analysis/). */
  keepUnits?: boolean;
  /** Tests only, in-process: build bots another way (e.g. wrapped in a spy). Can't cross to workers. */
  factory?: (name: AgentName) => Agent;
  /** Settings for every Top-X% bot at the table (missing ones keep the defaults). */
  topx?: Partial<TopXOptions>;
  /** Postflop rule for PokerEV and the Top-X% bots (default "shared"). */
  postflop?: PostflopStyle;
  /**
   * Duplicate only: compare bot A with bot B on the same cards. For each set and each seat, A's average
   * result in that seat minus B's average in that seat (both played the same seat's cards).
   */
  compare?: [AgentName, AgentName];
}

/**
 * Paired comparison sums. Kept in whole chips so totals stay exact and identical however a run is
 * split: each value is A_sum·countB − B_sum·countA, so the per-hand difference is value / divisor.
 */
export interface CompareSums {
  a: AgentName;
  b: AgentName;
  /** Per seat. */
  seatSum: number[];
  seatSumSq: number[];
  seatDivisor: number[];
  /** All seats together: A's average per hand minus B's. */
  allSum: number;
  allSumSq: number;
  allDivisor: number;
}

export interface BatchResult {
  mode: Mode;
  /** Units played (hands, or duplicate sets). */
  units: number;
  hands: number;
  /** Per slot: total chips won, and the sum of squared per-unit results (for standard deviations). */
  slotSum: number[];
  slotSumSq: number[];
  /** Per position (seat): total chips won. */
  positionSum: number[];
  /** Per slot and seat (slot-major, n×n): total chips won and hands played there. */
  slotSeatSum: number[];
  slotSeatHands: number[];
  compare?: CompareSums;
  showdowns: number;
  actions: number;
  /** Per slot: hands where it voluntarily put chips in preflop (call or raise; blinds don't count). */
  vpip: number[];
  /** Per slot: hands where it raised preflop. */
  pfr: number[];
  /** Per slot: hands where it won chips (plays any part in "hands won" vs "money won"). */
  won: number[];
  /** Decision counts by bot and source, e.g. "pokerev chart:open". */
  counters: Record<string, number>;
  /** Order-independent fingerprint of every unit's result: equal hashes ⇒ the same games were played. */
  hash: number;
  /** Per-unit slot results, unit-major (only with keepUnits). */
  unitResults?: Int32Array;
  /** First unit in unitResults. */
  unitsFrom?: number;
}

export function emptyResult(players: number, mode: Mode = "fixed"): BatchResult {
  const z = () => new Array<number>(players).fill(0);
  return {
    mode, units: 0, hands: 0, slotSum: z(), slotSumSq: z(), positionSum: z(),
    slotSeatSum: new Array<number>(players * players).fill(0), slotSeatHands: new Array<number>(players * players).fill(0),
    showdowns: 0, actions: 0,
    vpip: z(), pfr: z(), won: z(), counters: {}, hash: 0,
  };
}

/** Which slot sits in each position for rotation k. */
export function seating(n: number, k: number): number[] {
  return Array.from({ length: n }, (_, p) => (((p - k) % n) + n) % n);
}

export function runBatch(spec: BatchSpec): BatchResult {
  const mode = spec.mode ?? "fixed";
  const n = spec.agents.length;
  // One instance per name, shared by every slot with that name, so counters add up per bot.
  const make = spec.factory ?? ((name: AgentName) => createAgent(name, { topx: spec.topx, postflop: spec.postflop }));
  const byName = new Map(spec.agents.map((name) => [name, make(name)]));
  const slots: Agent[] = spec.agents.map((name) => byName.get(name)!);
  const r = emptyResult(n, mode);
  const unitSlot = new Array<number>(n);
  const keep = spec.keepUnits ? new Int32Array((spec.to - spec.from) * n) : undefined;
  const deck = newDeck();
  const table = new Array<Agent>(n);

  const cmp = spec.compare;
  if (cmp && mode !== "duplicate") throw new Error("compare needs duplicate mode (both bots must play the same cards)");
  if (cmp && (!spec.agents.includes(cmp[0]) || !spec.agents.includes(cmp[1]))) throw new Error(`compare: both ${cmp.join(" and ")} must be at the table`);
  // In duplicate every slot sits in every seat once per set, so each seat sees A and B a fixed number of times.
  const countA = cmp ? spec.agents.filter((x) => x === cmp[0]).length : 0;
  const countB = cmp ? spec.agents.filter((x) => x === cmp[1]).length : 0;
  if (cmp) {
    r.compare = {
      a: cmp[0], b: cmp[1],
      seatSum: new Array(n).fill(0), seatSumSq: new Array(n).fill(0), seatDivisor: new Array(n).fill(countA * countB),
      allSum: 0, allSumSq: 0, allDivisor: n * countA * countB,
    };
  }
  const aSeat = new Array<number>(n), bSeat = new Array<number>(n);

  for (let u = spec.from; u < spec.to; u++) {
    const seed = handSeed(spec.runSeed, u);
    unitSlot.fill(0);
    aSeat.fill(0);
    bSeat.fill(0);
    const rotations = mode === "duplicate" ? n : 1;
    for (let k = 0; k < rotations; k++) {
      const rot = mode === "duplicate" ? k : mode === "rotate" ? u % n : 0;
      const seat = seating(n, rot);
      for (let p = 0; p < n; p++) table[p] = slots[seat[p]];
      // Same deck for every rotation; bots get their own stream per rotation, so duplicate cancels
      // card luck but not a random bot's own coin flips.
      deck.set(DECK_ORDER);
      new Rng(seed).shuffle(deck);
      const h = playHand(table, deck, new Rng((mix32(seed ^ 0xa5a5a5a5) ^ k) >>> 0));
      record(r, h, seat, unitSlot);
      if (cmp)
        for (let p = 0; p < n; p++) {
          const name = spec.agents[seat[p]];
          if (name === cmp[0]) aSeat[p] += h.deltas[p];
          else if (name === cmp[1]) bSeat[p] += h.deltas[p];
        }
    }
    if (r.compare) {
      let aAll = 0, bAll = 0;
      for (let p = 0; p < n; p++) {
        const d = aSeat[p] * countB - bSeat[p] * countA;
        r.compare.seatSum[p] += d;
        r.compare.seatSumSq[p] += d * d;
        aAll += aSeat[p];
        bAll += bSeat[p];
      }
      // A plays n·countA hands per set and B n·countB: (aAll/(n·cA) − bAll/(n·cB)) = (aAll·cB − bAll·cA)/(n·cA·cB).
      const d = aAll * countB - bAll * countA;
      r.compare.allSum += d;
      r.compare.allSumSq += d * d;
    }
    let fp = mix32(u);
    for (let i = 0; i < n; i++) {
      const v = unitSlot[i];
      r.slotSum[i] += v;
      r.slotSumSq[i] += v * v;
      fp = mix32(fp ^ (v | 0));
      if (keep) keep[(u - spec.from) * n + i] = v;
    }
    r.hash = (r.hash + fp) >>> 0; // a sum, so slice order doesn't matter
    r.units++;
  }
  for (const [name, a] of byName)
    for (const [key, c] of Object.entries(a.counters ?? {})) r.counters[`${name} ${key}`] = (r.counters[`${name} ${key}`] ?? 0) + c;
  checkExact(r);
  if (keep) { r.unitResults = keep; r.unitsFrom = spec.from; }
  return r;
}

const DECK_ORDER = newDeck();

function record(r: BatchResult, h: HandResult, seat: number[], unitSlot: number[]) {
  const n = seat.length;
  r.hands++;
  if (h.showdown) r.showdowns++;
  r.actions += h.history.length;
  for (let p = 0; p < n; p++) {
    unitSlot[seat[p]] += h.deltas[p];
    r.positionSum[p] += h.deltas[p];
    r.slotSeatSum[seat[p] * n + p] += h.deltas[p];
    r.slotSeatHands[seat[p] * n + p]++;
    if (h.deltas[p] > 0) r.won[seat[p]]++;
  }
  let vp = 0, pf = 0; // bitmasks by position
  for (const a of h.history) {
    if (a.street !== 0) break;
    if (a.type === "call" || a.type === "raise" || a.type === "bet") vp |= 1 << a.position;
    if (a.type === "raise" || a.type === "bet") pf |= 1 << a.position;
  }
  for (let p = 0; p < n; p++) {
    if (vp & (1 << p)) r.vpip[seat[p]]++;
    if (pf & (1 << p)) r.pfr[seat[p]]++;
  }
}

/** Sums stay exact integers below 2^53; past that, merging in another order could change the last bits. */
function checkExact(r: BatchResult) {
  const c = r.compare;
  const extra = c ? [...c.seatSum, ...c.seatSumSq, c.allSum, c.allSumSq] : [];
  for (const x of [...r.slotSum, ...r.slotSumSq, ...r.positionSum, ...r.slotSeatSum, ...extra])
    if (!Number.isSafeInteger(x)) throw new Error("Result sums passed 2^53 and are no longer exact: run fewer units per batch");
}

export function mergeResults(parts: readonly BatchResult[]): BatchResult {
  const out = emptyResult(parts[0].slotSum.length, parts[0].mode);
  const add = (a: number[], b: number[]) => b.forEach((x, i) => (a[i] += x));
  for (const r of parts) {
    if (r.mode !== out.mode) throw new Error("Can't merge batches from different modes");
    out.units += r.units;
    out.hands += r.hands;
    out.showdowns += r.showdowns;
    out.actions += r.actions;
    out.hash = (out.hash + r.hash) >>> 0;
    add(out.slotSum, r.slotSum);
    add(out.slotSumSq, r.slotSumSq);
    add(out.positionSum, r.positionSum);
    add(out.vpip, r.vpip);
    add(out.pfr, r.pfr);
    add(out.won, r.won);
    add(out.slotSeatSum, r.slotSeatSum);
    add(out.slotSeatHands, r.slotSeatHands);
    if (r.compare) {
      out.compare ??= { ...r.compare, seatSum: new Array(r.compare.seatSum.length).fill(0), seatSumSq: new Array(r.compare.seatSum.length).fill(0), allSum: 0, allSumSq: 0 };
      add(out.compare.seatSum, r.compare.seatSum);
      add(out.compare.seatSumSq, r.compare.seatSumSq);
      out.compare.allSum += r.compare.allSum;
      out.compare.allSumSq += r.compare.allSumSq;
    }
    for (const [k, c] of Object.entries(r.counters)) out.counters[k] = (out.counters[k] ?? 0) + c;
  }
  checkExact(out);
  const kept = parts.filter((p) => p.unitResults);
  if (kept.length === parts.length && kept.length) {
    const sorted = [...kept].sort((a, b) => a.unitsFrom! - b.unitsFrom!);
    const n = out.slotSum.length;
    out.unitResults = new Int32Array(out.units * n);
    let at = 0;
    for (const p of sorted) { out.unitResults.set(p.unitResults!, at); at += p.unitResults!.length; }
    out.unitsFrom = sorted[0].unitsFrom;
  }
  return out;
}

/** Splits [0, units) into `parts` near-equal slices. */
export function slices(units: number, parts: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < parts; k++) {
    const from = Math.floor((units * k) / parts);
    const to = Math.floor((units * (k + 1)) / parts);
    if (to > from) out.push([from, to]);
  }
  return out;
}
