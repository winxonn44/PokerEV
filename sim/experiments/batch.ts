/**
 * Plays a numbered range of hands and sums the results. Hand i always uses handSeed(runSeed, i), so a
 * run split into any number of slices, played in any order, gives exactly the same totals and hash.
 */
import { createAgent } from "../agents";
import { playSeededHand } from "../engine/game";
import { handSeed, mix32 } from "../engine/rng";
import type { AgentName } from "./config";

export interface BatchSpec {
  /** One bot per position, in the app's seat order (index 0 acts first preflop). */
  agents: AgentName[];
  runSeed: number;
  /** Hands [from, to). */
  from: number;
  to: number;
}

export interface BatchResult {
  hands: number;
  /** Total chips won per position. */
  deltaSum: number[];
  /** Sum of squared per-hand results per position (for standard deviations). */
  deltaSumSq: number[];
  showdowns: number;
  actions: number;
  /** Hands where each position voluntarily put chips in preflop (call or raise; blinds don't count). */
  vpip: number[];
  /** Hands where each position raised preflop. */
  pfr: number[];
  /** Decision counts by bot and source, e.g. "pokerev chart:open". */
  counters: Record<string, number>;
  /** Order-independent fingerprint of every hand's result: equal hashes ⇒ the same hands were played. */
  hash: number;
}

export function emptyResult(players: number): BatchResult {
  return {
    hands: 0, deltaSum: new Array(players).fill(0), deltaSumSq: new Array(players).fill(0), showdowns: 0, actions: 0,
    vpip: new Array(players).fill(0), pfr: new Array(players).fill(0), counters: {}, hash: 0,
  };
}

export function runBatch(spec: BatchSpec): BatchResult {
  // One instance per name, shared by every seat that name sits in, so counters add up per bot.
  const byName = new Map(spec.agents.map((n) => [n, createAgent(n)]));
  const agents = spec.agents.map((n) => byName.get(n)!);
  const r = emptyResult(agents.length);
  for (let i = spec.from; i < spec.to; i++) {
    const h = playSeededHand(agents, handSeed(spec.runSeed, i));
    let fp = mix32(i);
    for (let p = 0; p < h.deltas.length; p++) {
      const d = h.deltas[p];
      r.deltaSum[p] += d;
      r.deltaSumSq[p] += d * d;
      fp = mix32(fp ^ (d | 0));
    }
    r.hash = (r.hash + fp) >>> 0; // a sum, so slice order doesn't matter
    r.hands++;
    if (h.showdown) r.showdowns++;
    r.actions += h.history.length;
    const vp = new Array<boolean>(agents.length).fill(false), pf = new Array<boolean>(agents.length).fill(false);
    for (const a of h.history) {
      if (a.street !== 0) break;
      if (a.type === "call" || a.type === "raise" || a.type === "bet") vp[a.position] = true;
      if (a.type === "raise" || a.type === "bet") pf[a.position] = true;
    }
    for (let p = 0; p < agents.length; p++) { if (vp[p]) r.vpip[p]++; if (pf[p]) r.pfr[p]++; }
  }
  for (const [name, a] of byName) for (const [k, c] of Object.entries(a.counters ?? {})) r.counters[`${name} ${k}`] = (r.counters[`${name} ${k}`] ?? 0) + c;
  return r;
}

export function mergeResults(parts: readonly BatchResult[]): BatchResult {
  const out = emptyResult(parts[0].deltaSum.length);
  for (const r of parts) {
    out.hands += r.hands;
    out.showdowns += r.showdowns;
    out.actions += r.actions;
    out.hash = (out.hash + r.hash) >>> 0;
    r.deltaSum.forEach((d, p) => (out.deltaSum[p] += d));
    r.deltaSumSq.forEach((d, p) => (out.deltaSumSq[p] += d));
    r.vpip.forEach((d, p) => (out.vpip[p] += d));
    r.pfr.forEach((d, p) => (out.pfr[p] += d));
    for (const [k, c] of Object.entries(r.counters)) out.counters[k] = (out.counters[k] ?? 0) + c;
  }
  return out;
}

/** Splits [0, hands) into `parts` near-equal slices. */
export function slices(hands: number, parts: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < parts; k++) {
    const from = Math.floor((hands * k) / parts);
    const to = Math.floor((hands * (k + 1)) / parts);
    if (to > from) out.push([from, to]);
  }
  return out;
}
