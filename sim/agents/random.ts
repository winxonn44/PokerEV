import type { Agent } from "./types";

/**
 * Picks a kind of action uniformly (fold / check / call / bet-or-raise, whichever are legal), then a
 * raise size uniformly. Facing a bet it folds about a third of the time. The weakest possible opponent,
 * and the engine's stress test: it reaches every legal action, including odd all-ins.
 */
export const randomAgent: Agent = {
  name: "random",
  act(view, rng) {
    const l = view.legal;
    const kinds: ("fold" | "check" | "call" | "raise")[] = [];
    if (l.canFold) kinds.push("fold");
    if (l.canCheck) kinds.push("check");
    if (l.canCall) kinds.push("call");
    if (l.raises.length) kinds.push("raise");
    const k = kinds[rng.int(kinds.length)];
    return k === "raise" ? { type: "raise", to: l.raises[rng.int(l.raises.length)] } : { type: k };
  },
};
