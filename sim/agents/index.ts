import type { AgentName } from "../experiments/config";
import { maniacAgent } from "./maniac";
import { createPokerEV } from "./pokerev";
import { randomAgent } from "./random";
import { rockAgent } from "./rock";
import { stationAgent } from "./station";
import { createTopX } from "./topx";
import type { Agent } from "./types";

const FACTORIES: Record<AgentName, () => Agent> = {
  pokerev: createPokerEV,
  topx: () => createTopX(),
  random: () => randomAgent,
  station: () => stationAgent,
  maniac: () => maniacAgent,
  rock: () => rockAgent,
};

/** A fresh bot by name. Bots that count their decisions get new counters each time. */
export function createAgent(name: AgentName): Agent {
  return FACTORIES[name]();
}
