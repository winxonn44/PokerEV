import { betAtLeast, jam, passive, raiseMenu } from "./actions";
import type { Agent } from "./types";

/**
 * Maniac: never folds and raises whenever it can. Preflop it makes the menu raise every time, which
 * climbs open → 3-bet → all-in. After the flop it bets the pot, and raises all-in facing a bet.
 */
export const maniacAgent: Agent = {
  name: "maniac",
  act(v) {
    if (!v.legal.raises.length) return passive(v);
    if (v.street === 0) return raiseMenu(v);
    return v.toCall > 0 ? jam(v) : betAtLeast(v, v.pot);
  },
};
