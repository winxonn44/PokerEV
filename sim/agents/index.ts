import type { AgentName } from "../experiments/config";
import { randomAgent } from "./random";
import { stationAgent } from "./station";
import type { Agent } from "./types";

const AGENTS: Partial<Record<AgentName, Agent>> = {
  random: randomAgent,
  station: stationAgent,
};

/** The bot with this name. The rest of the roster (pokerev, maniac, rock, topx) arrives in S3. */
export function getAgent(name: AgentName): Agent {
  const a = AGENTS[name];
  if (!a) throw new Error(`Bot "${name}" isn't built yet (S3). Built: ${Object.keys(AGENTS).join(", ")}`);
  return a;
}
