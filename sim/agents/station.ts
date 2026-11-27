import type { Agent } from "./types";

/** Calling station: never folds, never bets or raises. Checks when it can, calls otherwise. */
export const stationAgent: Agent = {
  name: "station",
  act(view) {
    return view.legal.canCheck ? { type: "check" } : { type: "call" };
  },
};
