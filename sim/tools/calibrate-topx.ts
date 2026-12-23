/**
 * Calibrates the E3 control: the Top-X% open size at which Top-X% plays as many hands as PokerEV
 * (EXPERIMENT_PLAN: "X set to PokerEV's average VPIP").
 *
 * Both are measured the same way: six copies at a 6-max table, seats rotating, same seed and hands.
 * It matches VPIP only (how often each puts money in preflop), never results, so nothing is tuned to win.
 * The 3-bet and call sizes stay at their defaults (the means of PokerEV's own facing-a-raise charts).
 *
 *   npx tsx sim/tools/calibrate-topx.ts [--hands N]
 */
import { parseArgs } from "node:util";
import { DEFAULT_TOPX } from "../agents/topx";
import { runBatch } from "../experiments/batch";
import type { AgentName } from "../experiments/config";

const { values } = parseArgs({ options: { hands: { type: "string", default: "300000" } } });
const hands = Number(values.hands);
const SEED = 20261203;

function vpip(name: AgentName, open?: number): number {
  const r = runBatch({ agents: Array(6).fill(name), runSeed: SEED, mode: "rotate", from: 0, to: hands, topx: open === undefined ? undefined : { open } });
  return (100 * r.vpip.reduce((a, b) => a + b, 0)) / (r.hands * 6);
}

const target = vpip("pokerev");
console.log(`PokerEV VPIP, six copies at 6-max: ${target.toFixed(2)}%`);
console.log(`Top-X% defaults: open ${DEFAULT_TOPX.open.toFixed(2)}%, 3-bet ${DEFAULT_TOPX.threeBet.toFixed(2)}%, call ${DEFAULT_TOPX.call.toFixed(2)}% → VPIP ${vpip("topx").toFixed(2)}%`);

// VPIP rises with open%, in steps (one hand class at a time). Bisect to 0.05%.
let lo = 5, hi = 80;
while (hi - lo > 0.05) {
  const mid = (lo + hi) / 2;
  if (vpip("topx", mid) < target) lo = mid;
  else hi = mid;
}
// lo is the last step below the target and hi the first at or above it: keep whichever is closer.
const [vLo, vHi] = [vpip("topx", lo), vpip("topx", hi)];
const open = Math.round((Math.abs(vLo - target) <= Math.abs(vHi - target) ? lo : hi) * 100) / 100;
console.log(`Steps either side: open ${lo.toFixed(2)}% → ${vLo.toFixed(2)}%, open ${hi.toFixed(2)}% → ${vHi.toFixed(2)}%`);
console.log(`Calibrated open: ${open}% → Top-X% VPIP ${vpip("topx", open).toFixed(2)}% (target ${target.toFixed(2)}%)`);
