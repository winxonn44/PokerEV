/** Small helpers that turn an intent ("raise", "call", "fold") into a legal Action for this view. */
import type { Action, PlayerView } from "../engine/view";

/** Call if there's a bet, otherwise check. */
export const passive = (v: PlayerView): Action => (v.legal.canCall ? { type: "call" } : { type: "check" });

/** Fold if there's a bet, otherwise check (never fold for free). */
export const giveUp = (v: PlayerView): Action => (v.legal.canFold ? { type: "fold" } : { type: "check" });

/** The menu's standard raise (open, 3-bet, …): the smallest allowed size. Calls or checks if raising isn't allowed. */
export const raiseMenu = (v: PlayerView): Action =>
  v.legal.raises.length ? { type: "raise", to: v.legal.raises[0] } : passive(v);

/** All-in (the largest allowed raise), or call if raising isn't allowed. */
export const jam = (v: PlayerView): Action =>
  v.legal.raises.length ? { type: "raise", to: v.legal.raises[v.legal.raises.length - 1] } : passive(v);

/** Bet or raise to the smallest allowed size that's at least `target`, else the largest. */
export function betAtLeast(v: PlayerView, target: number): Action {
  const r = v.legal.raises;
  if (!r.length) return passive(v);
  return { type: "raise", to: r.find((x) => x >= target) ?? r[r.length - 1] };
}
