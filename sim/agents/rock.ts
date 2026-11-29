import { giveUp, passive, raiseMenu } from "./actions";
import { topPercent } from "./handRank169";
import { sharedPostflop } from "./postflop";
import { readPreflop } from "./preflop";
import type { Agent } from "./types";

/** The rock's whole range: the top 10% of hands, from every seat. */
export const ROCK_RANGE = topPercent(10);

/**
 * Rock (tight-passive): plays only the top 10%. Raises them when nobody has raised yet; facing any
 * raise it just calls with them, never re-raises. Everything else folds (or checks in the BB).
 * After the flop: the shared rule.
 */
export const rockAgent: Agent = {
  name: "rock",
  act(v) {
    if (v.street > 0) return sharedPostflop(v);
    const s = readPreflop(v);
    if (!ROCK_RANGE.has(s.hand)) return giveUp(v);
    return s.raises === 0 ? raiseMenu(v) : passive(v);
  },
};
