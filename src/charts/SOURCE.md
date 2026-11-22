# Where the charts come from

Written by hand for PokerFold (2026-11-21), modeled on the layout of the PokerSkill preflop charts
(pokerskill.com/charts): 13×13 grids, one action per hand, no mixed frequencies. The ranges are our own
text data, not copied from their grids.

**Assumes:** cash game, about 100 big blinds deep, no ante, opens to 2.5 BB (3 BB from the small blind),
3-bets to about 3× in position and 4× out of position.

- `open/*.json`: open-raise ranges for each seat when everyone folds to you. Any hand not listed folds.
  `HU_BTN` is heads-up, where the button is also the small blind.
- `vsRaise/*.json`: what to do facing one raise. `raise` means 3-bet, `call` means call, anything else folds.
  Named `<you>_vs_<raiser group>`:
  - you: `ip` (any non-blind seat), `sb`, `bb`
  - raiser group: `early` (UTG to UTG+2), `middle` (LJ, HJ), `late` (CO, BTN), `sb`

These are simplified teaching ranges. Tests in `tests/charts.test.ts` check they're valid, nested and sensibly sized.
