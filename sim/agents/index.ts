import type { AgentName } from "../experiments/config";
import { maniacAgent } from "./maniac";
import { MIXES, createMix, type MixName } from "./mixed";
import { createPokerEV } from "./pokerev";
import type { PostflopStyle } from "./postflop";
import { randomAgent } from "./random";
import { rockAgent } from "./rock";
import { stationAgent } from "./station";
import { createTopX, DEFAULT_TOPX, type TopXOptions } from "./topx";
import type { Agent } from "./types";

export interface AgentOptions {
  /** Settings for Top-X% (missing ones keep DEFAULT_TOPX). */
  topx?: Partial<TopXOptions>;
  /** Postflop rule for PokerEV and both Top-X% bots (default: the shared rule). The others ignore it. */
  postflop?: PostflopStyle;
}

const FACTORIES: Record<Exclude<AgentName, MixName>, (o: AgentOptions) => Agent> = {
  pokerev: (o) => createPokerEV(o.postflop),
  topx: (o) => createTopX({ ...DEFAULT_TOPX, ...o.topx }, o.postflop),
  random: () => randomAgent,
  station: () => stationAgent,
  maniac: () => maniacAgent,
  rock: () => rockAgent,
};

/** A fresh bot by name. Bots that count their decisions get new counters each time. */
export function createAgent(name: AgentName, opts: AgentOptions = {}): Agent {
  if (name in MIXES) return createMix(name as MixName, opts.postflop);
  return FACTORIES[name as Exclude<AgentName, MixName>](opts);
}
