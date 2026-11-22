import { expandRange } from "../poker/ranges";
import type { Hand } from "../poker/hands";

import UTG from "./open/UTG.json";
import UTG1 from "./open/UTG1.json";
import UTG2 from "./open/UTG2.json";
import LJ from "./open/LJ.json";
import HJ from "./open/HJ.json";
import CO from "./open/CO.json";
import BTN from "./open/BTN.json";
import SB from "./open/SB.json";
import HU_BTN from "./open/HU_BTN.json";

import ip_vs_early from "./vsRaise/ip_vs_early.json";
import ip_vs_middle from "./vsRaise/ip_vs_middle.json";
import ip_vs_late from "./vsRaise/ip_vs_late.json";
import sb_vs_early from "./vsRaise/sb_vs_early.json";
import sb_vs_middle from "./vsRaise/sb_vs_middle.json";
import sb_vs_late from "./vsRaise/sb_vs_late.json";
import bb_vs_early from "./vsRaise/bb_vs_early.json";
import bb_vs_middle from "./vsRaise/bb_vs_middle.json";
import bb_vs_late from "./vsRaise/bb_vs_late.json";
import bb_vs_sb from "./vsRaise/bb_vs_sb.json";
import hu_bb_vs_btn from "./vsRaise/hu_bb_vs_btn.json";

/** A chart as written in the JSON files. Any hand not listed is a fold. */
export interface ChartSource {
  name: string;
  raise: string[];
  call?: string[];
}

/** A chart with its shorthand expanded into hand sets. */
export interface Chart {
  id: string;
  name: string;
  raise: Set<Hand>;
  call: Set<Hand>;
}

function load(id: string, src: ChartSource): Chart {
  const raise = expandRange(src.raise);
  const call = expandRange(src.call ?? []);
  for (const h of call) {
    if (raise.has(h)) throw new Error(`Chart ${id}: "${h}" is both raise and call`);
  }
  return { id, name: src.name, raise, call };
}

const SOURCES = {
  "open/UTG": UTG,
  "open/UTG+1": UTG1,
  "open/UTG+2": UTG2,
  "open/LJ": LJ,
  "open/HJ": HJ,
  "open/CO": CO,
  "open/BTN": BTN,
  "open/SB": SB,
  "open/HU_BTN": HU_BTN,
  "vs/ip_early": ip_vs_early,
  "vs/ip_middle": ip_vs_middle,
  "vs/ip_late": ip_vs_late,
  "vs/sb_early": sb_vs_early,
  "vs/sb_middle": sb_vs_middle,
  "vs/sb_late": sb_vs_late,
  "vs/bb_early": bb_vs_early,
  "vs/bb_middle": bb_vs_middle,
  "vs/bb_late": bb_vs_late,
  "vs/bb_sb": bb_vs_sb,
  "vs/hu_bb_btn": hu_bb_vs_btn,
} satisfies Record<string, ChartSource>;

export type ChartId = keyof typeof SOURCES;

export const CHARTS: Record<ChartId, Chart> = Object.fromEntries(
  Object.entries(SOURCES).map(([id, src]) => [id, load(id, src)]),
) as Record<ChartId, Chart>;
