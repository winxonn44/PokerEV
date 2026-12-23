import type { AgentName } from "../experiments/config";
import { maniacAgent } from "./maniac";
import { createPokerEV } from "./pokerev";
import { randomAgent } from "./random";
import { rockAgent } from "./rock";
import { stationAgent } from "./station";
import { createTopX, DEFAULT_TOPX, type TopXOptions } from "./topx";
import type { Agent } from "./types";

export interface AgentOptions {
  /** Settings for Top-X% (missing ones keep DEFAULT_TOPX). */
  topx?: Partial<TopXOptions>;
}

const FACTORIES: Record<AgentName, (o: AgentOptions) => Agent> = {
  pokerev: createPokerEV,
  topx: (o) => createTopX({ ...DEFAULT_TOPX, ...o.topx }),
  random: () => randomAgent,
  station: () => stationAgent,
  maniac: () => maniacAgent,
  rock: () => rockAgent,
};

/** A fresh bot by name. Bots that count their decisions get new counters each time. */
export function createAgent(name: AgentName, opts: AgentOptions = {}): Agent {
  return FACTORIES[name](opts);
}
