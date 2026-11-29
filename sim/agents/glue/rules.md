# Glue rules (v1, frozen 2026-11-27)

The app answers two questions: *folded to me* and *facing one raise*. A full game asks more, so the
PokerEV bot needs written rules for the gaps. They're listed here with the reason for each, and the
simulator counts every decision by source (`chart:*` vs `glue:*`), so each result can say how much of
it came from the app's charts and how much from these rules.

**Frozen.** Don't change these after seeing any E1–E3 result. If a rule has to change, give it a new
version, say why in `docs/EXPERIMENTS.md`, and rerun everything. `sim/tests/s3.test.ts` pins the lists.

## From the app (not glue)

| Source | Spot | What the bot does |
|---|---|---|
| `chart:open` | Folded to me | `decide()` from the app. Raise → the menu open (2.5 BB, 3 BB from the SB); fold → fold |
| `chart:vs-raise` | One raise, no callers, my first action | `decide()` with `raisedBy`. Raise → the menu 3-bet (3× in position, 4× from the blinds); call; fold |

## Glue

| Source | Spot | Rule | Why |
|---|---|---|---|
| `glue:limpers` | Limpers in front, no raise | Raise with the **open chart one step tighter** (HJ uses LJ's, BTN uses CO's, …); the menu adds 1 BB per limper. Fold the rest | Limpers mean more players and less fold equity, so play tighter. **The SB uses CO's chart**, not BTN's, because BTN's chart (47.8%) is wider than the SB's own (42.1%). That's not tighter |
| `glue:bb-vs-limp` | BB, limpers, no raise | Raise with the BB-vs-SB `raise` list (heads-up: the BB-vs-BTN list); check the rest | The plan's rule for an SB limp, used for any limped pot: the BB closes the action and already has a chart for the closest spot |
| `glue:multiway` | One raise plus callers, my first action | The chart for that raiser: 3-bet its `raise` hands; call only **pairs and suited aces** from its `call` list; fold the rest | Multiway pots favor hands that make sets and nut flushes over offsuit broadways |
| `glue:vs-3bet` | I opened and got 3-bet once | 4-bet all-in **QQ+, AK**; call **JJ–TT, AQs, AJs, KQs**; fold the rest ([`vs3bet.json`](vs3bet.json)) | A standard tight response at 100 BB; the menu makes every 4-bet an all-in |
| `glue:vs-4bet` | I 3-bet (or raised again) and got raised | Call or jam **QQ+, AK**; fold the rest | Same list as the 4-bet |
| `glue:after-calling` | I called (or checked) and someone raised behind | Jam **QQ+, AK**; fold the rest | Squeezes. Not in the plan's table; added because the engine reaches it |
| `glue:cold-3bet` | Two or more raises before my first action | Jam **QQ+, AK**; fold the rest | No cold calls of 3-bets. Not in the plan's table; added because the engine reaches it |
| `postflop` | Flop, turn, river | The shared postflop rule ([`../postflop.ts`](../postflop.ts)) | The control: every non-trivial bot uses it |

## Top-X% (the E3 control)

Top-X% uses **the same structure and the same later-street glue** (`vs-3bet`, `vs-4bet`,
`after-calling`, `cold-3bet`, postflop), but one set of ranges for every seat, cut from the fixed hand
order in `handRank169.json`:

| Source | Spot | Rule |
|---|---|---|
| `range:open` | Folded to me, or limpers in front | Raise the top `open`% (default 33.9%, the mean of PokerEV's 6-max open charts); fold the rest. No limper adjustment, because that adjustment is positional in PokerEV |
| `range:bb-vs-limp` | BB, limpers | Raise the 3-bet set; check the rest |
| `range:vs-raise` | One raise | 3-bet the top `threeBet`% (default 5.6%), call the next `call`% (default 16.9%), fold the rest. Defaults are the means of PokerEV's facing-a-raise charts |
| `range:multiway` | Raise plus callers | 3-bet the 3-bet set; call only pairs and suited aces from the call set |

So the only thing Top-X% lacks compared with PokerEV is the per-seat (and per-raiser) shape of the
ranges. E3 sets `open` to PokerEV's measured VPIP (S5).
