import type { Rng } from "../engine/rng";
import type { Action, PlayerView } from "../engine/view";

/**
 * A bot. It sees only a PlayerView and answers with an Action. Any randomness must come from the
 * `rng` it's handed (seeded per hand by the engine), never Math.random, so runs can be replayed.
 */
export interface Agent {
  name: string;
  act(view: PlayerView, rng: Rng): Action;
  /** Optional decision counts by source (e.g. "chart:open", "glue:vs-3bet"), summed into run results. */
  counters?: Record<string, number>;
}
