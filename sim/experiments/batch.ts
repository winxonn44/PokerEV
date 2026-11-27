/**
 * Plays a numbered range of hands and sums the results. Hand i always uses handSeed(runSeed, i), so a
 * run split into any number of slices, played in any order, gives exactly the same totals and hash.
 */
import { getAgent } from "../agents";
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
  /** Order-independent fingerprint of every hand's result: equal hashes ⇒ the same hands were played. */
  hash: number;
}

export function emptyResult(players: number): BatchResult {
  return { hands: 0, deltaSum: new Array(players).fill(0), deltaSumSq: new Array(players).fill(0), showdowns: 0, actions: 0, hash: 0 };
}

export function runBatch(spec: BatchSpec): BatchResult {
  const agents = spec.agents.map(getAgent);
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
  }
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
