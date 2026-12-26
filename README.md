# PokerEV

**Preflop advice for No-Limit Hold'em cash games, in three taps.**
Set the number of players, tap your seat at the table, pick your two cards, and PokerEV tells you
to **raise, call or fold**, and why. If someone has already raised, tap their seat and the answer
changes to match.

The whole range for your spot is shown on the hand grid at the same time. So the app answers the
question and teaches you the chart while you play.

> Screenshot: _add `docs/screenshot.png` (phone and desktop) here._

---

## Why this exists

Preflop is the decision you face most often in poker, and the one with the clearest "right" answers.
Strong players have them memorized as **range charts**: 13×13 grids saying which hands to play from
which seat. Charts are hard to use in practice, though:

- **There are a lot of them.** One per seat for opening, more for facing a raise, and they change with table size.
- **They're printed as images.** Reading a tiny grid on a phone between hands is slow and error-prone.
- **They don't explain themselves.** A cell says "raise," not "open to 2.5 BB from the hijack."

PokerEV turns the charts into **data plus a small decision engine**, then puts a fast interface on
top. As an engineering project, it shows how to take expert knowledge (the charts) and make it
testable: every range is plain text, every rule has a test, and the interface never makes a decision
of its own.

---

## Features

- **Any table size from 2 to 9 players**, including heads-up.
- **Two situations:** everyone folded to you (open-raise charts), or one player raised (3-bet / call / fold charts).
- **Seat picker shaped like a poker table**, with the dealer button and the raiser's chips shown on it.
- **13×13 hand grid** that doubles as the range chart: every cell is colored by what this spot says to do.
- **One-line reason** with every answer, such as "3-bet the CO raise to about 4×".
- **Works on phones**: one column on mobile, three columns on desktop, answer pinned where your thumb is.
- **Accessible**: the whole grid works with arrow keys, screen readers hear hands as "ace king suited, raise",
  and color is never the only signal.
- **No server and no tracking.** Everything runs in the browser. The only thing stored is your last player count, in local storage.

---

## How it works

PokerEV is a small, pure decision engine (`src/poker/`) with a React interface on top
(`src/components/`). The engine has no UI code and the UI has no poker logic, so the engine can be
tested on its own and reused, for example by the bot simulation on the roadmap.

### 1. Hand abstraction: 1,326 hands → 169 classes

There are C(52,2) = 1,326 two-card combinations, but before the flop only rank and "same suit or not"
matter. That collapses them into **169 hand classes**:

| Class | Example | Count | Combos each | Total combos |
|---|---|---|---|---|
| Pairs | `QQ` | 13 | 6 | 78 |
| Suited | `AKs` | 78 | 4 | 312 |
| Offsuit | `AKo` | 78 | 12 | 936 |

`normalizeHand()` turns loose input into a canonical code: higher rank first, `s`/`o` suffix,
`10`→`T`, so `"ka s"` becomes `AKs`. `gridHand(row, col)` and `handCell(hand)` map between codes and
grid cells: pairs on the diagonal, suited above it, offsuit below. Tests prove the two functions are
exact inverses for all 169 cells.

Range sizes below are weighted by **combos**, not classes. `AKo` is three times as common as `AKs`.

### 2. Range shorthand parser

Charts are written the way players write ranges, and `expandToken()` expands them:

| Shorthand | Meaning |
|---|---|
| `22+` | every pair from 22 up to AA |
| `A2s+` | A2s up to AKs (the kicker climbs to just below the top card) |
| `KTo+` | KTo, KJo, KQo |
| `99-66` | 99, 88, 77, 66 |
| `A5s-A2s` | A5s, A4s, A3s, A2s |

Each pattern is a small regular expression. `expandRange()` rejects any hand listed twice, so a chart
typo fails loudly at load time instead of silently giving a wrong answer.

### 3. Seat model: one set of charts for every table size

Seats are named from the full 9-handed order: `UTG, UTG+1, UTG+2, LJ, HJ, CO, BTN, SB, BB`. A table of
N players is **the last N seats** of that list, so 6 players is `LJ … BB`. The idea is that a range
depends on how many players are left to act behind you, not on the seat's name. The cutoff plays the
same hands at 6 or 9 players. This one rule lets 9 opening charts cover every table from 3 to 9
players. Heads-up is the exception: the button is also the small blind, so it gets its own chart.

### 4. Spot → chart resolution

`chartFor(spot)` is a decision table:

```
folded to you, BB             → no decision (you win the blinds)
folded to you, heads-up       → open/HU_BTN
folded to you, any other seat → open/<seat>
facing a raise, heads-up      → vs/hu_bb_btn
facing a raise                → vs/<you>_<raiser group>
      you:           ip (any non-blind seat) | sb | bb
      raiser group:  early (UTG–UTG+2) | middle (LJ, HJ) | late (CO, BTN) | sb
```

Grouping raisers keeps the number of charts small (11 facing-a-raise charts instead of dozens) while
keeping the distinction that matters most: an early raise means a strong range, a late raise a wide one.
Impossible spots, such as a raiser who acts after you, throw an error instead of guessing.

### 5. Action lookup

Each chart is expanded once, at load, into two hash sets (`raise`, `call`). Any hand in neither set is a
fold. Looking up an answer is then an O(1) set check. Loading also enforces that **raise and call never
overlap**, so every hand has exactly one answer.

### 6. Chart invariants

The charts are hand-written data, so tests guard their shape, not just their syntax:

- **Nesting:** every hand opened from an earlier seat is also opened from every later seat (UTG ⊂ UTG+1 ⊂ … ⊂ BTN).
- **Coverage:** every possible (players, seat, raiser) combination from 2 to 9 players resolves to a chart.
- **Sanity:** AA always raises, 72o always folds outside heads-up, and opening widths stay in expected bands.

Current range sizes (share of all 1,326 combos):

| Opening chart | Raise |
|---|---|
| UTG | 11.6% |
| UTG+1 | 13.0% |
| UTG+2 | 16.7% |
| LJ | 19.3% |
| HJ | 25.5% |
| CO | 34.8% |
| BTN | 47.8% |
| SB (raise or fold) | 42.1% |
| Heads-up button | 78.3% |

| Facing a raise | 3-bet | Call |
|---|---|---|
| In position vs early | 2.9% | 6.5% |
| In position vs middle | 3.5% | 9.4% |
| Button vs cutoff | 6.2% | 12.7% |
| SB vs early / middle / late | 2.9 / 4.2 / 9.8% | 2.7 / 4.2 / 4.2% |
| BB vs early / middle / late | 2.9 / 3.8 / 7.2% | 17.8 / 22.6 / 41.2% |
| BB vs SB | 12.5% | 47.7% |
| Heads-up BB vs button | 11.5% | 59.3% |

### 7. Interface details

- **Table layout:** seats are placed on an ellipse at angle `θᵢ = π/2 + (i + ½)·2π/N`, so action runs
  clockwise from your left like a real table. The dealer button and bet chips are placed on the line
  from each seat to the table's center, and bet chips are nudged sideways along the rail so they never cover the button.
- **Keyboard grid:** the 169 cells use a *roving tabindex*. The grid is one Tab stop, arrow keys move,
  and Home/End jump to the row's ends.
- **Motion:** the answer is acted out. A chip slides in for Raise or Call, and the cards flip face down
  for Fold. All motion turns off under `prefers-reduced-motion`.

---

## Assumptions and limits

PokerEV is a study and reference tool, not a solver. Its answers are only as good as its charts, and
the charts assume:

- **Cash game, about 100 big blinds deep**, no ante, standard sizes: open 2.5 BB (3 BB from the SB),
  3-bet about 3× in position and 4× out of position.
- **One action per hand.** Real equilibrium strategies mix (raise AJo 60% of the time, say). These charts round to the more common action.
- **Simplified, hand-written teaching ranges**, modeled on the layout of public preflop charts. They are not solver output.

Spots it **doesn't** cover yet: facing a 3-bet or 4-bet, limpers, a raise plus callers (multiway),
short or deep stacks, tournaments (ICM, antes), and anything after the flop.

---

## Tech stack

| Part | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) | Seat names, hand codes and actions are typed, so typos fail at compile time |
| UI | React 19 | Small amount of state; components map onto the screen's parts |
| Build / dev server | Vite 8 | Instant dev server, static build, no config to maintain |
| Tests | Vitest 5, Testing Library, jsdom | Shares Vite's config; UI tests click like a user would |
| Charts | JSON files | Ranges can be edited and reviewed without touching code |
| Styling | Plain CSS with custom properties | All colors and fonts in one tokens file; no framework |
| Fonts | Bodoni Moda, Public Sans, IBM Plex Mono (Google Fonts) | Playing-card style ranks, readable labels, aligned grid codes |

---

## Project structure

```
PokerEV/
├── index.html
├── public/favicon.svg
├── src/
│   ├── poker/
│   │   ├── hands.ts          # 169 hand classes, normalizeHand, grid mapping
│   │   ├── ranges.ts         # range shorthand parser
│   │   ├── seats.ts          # seatsFor(players), seatsBefore(seat)
│   │   └── decide.ts         # chartFor(spot), decide(spot, hand)
│   ├── charts/
│   │   ├── open/*.json       # open-raise ranges per seat + heads-up
│   │   ├── vsRaise/*.json    # 3-bet / call ranges facing one raise
│   │   ├── index.ts          # loads, expands and validates every chart
│   │   └── SOURCE.md         # what the charts assume
│   ├── components/           # PlayerStepper, Table, SituationToggle, HandGrid, AnswerTray
│   ├── styles/
│   │   ├── tokens.css        # colors, fonts, easing
│   │   └── app.css           # layout and components
│   ├── App.tsx               # state and wiring
│   └── main.tsx
├── tests/                    # one file per engine module + UI click-through
├── sim/
│   ├── engine/               # cards, seeded RNG, hand evaluators, equity, rules, pots, game loop, PlayerView
│   ├── agents/               # bots, the shared postflop rule, glue/ (rules the app doesn't cover)
│   ├── experiments/          # run.ts (CLI), config.ts, configs/*.json, batch.ts, worker.ts (threads)
│   ├── tools/                # verify-evaluator.ts (long evaluator checks), bench-engine.ts (speed)
│   ├── results/summary/      # run summaries (raw per-hand output is gitignored)
│   └── tests/                # simulator tests (Node environment)
└── docs/EXPERIMENTS.md       # experiment log
```

---

## Getting started

Needs Node 20 or newer (built with Node 24, tested on Node 26).

```bash
npm install
npm run dev        # open http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm test` | Runs all tests once |
| `npm run test:watch` | Re-runs tests on save |
| `npm run typecheck` | TypeScript check, no output |
| `npm run build` | Type-checks, then builds the static site into `dist/` |
| `npm run preview` | Serves the built site locally |
| `npm run sim -- <experiment>` | Runs a simulator experiment (see below) |
| `npm run sim:test` | Runs the simulator's tests |
| `npm run sim:verify` | Long evaluator check: every 7-card hand, plus 10M random hands against the slow oracle (~2.5 min; `-- --random 100000` for a 5-second version) |
| `npm run sim:bench` | Engine speed in hands/s, on one core and on all cores |
| `npm run analysis` | Rebuilds the results tables, figures and bootstrap check (`analysis/`, Python with numpy/pandas/matplotlib) |
| `npm run test:all` | App tests, then simulator tests |

The build is a static site with relative paths, so `dist/` can be hosted anywhere (GitHub Pages, Netlify, any static host).

### Editing a chart

Open a file in `src/charts/open/` or `src/charts/vsRaise/`, edit the `raise` or `call` list using the
shorthand above, and run `npm test`. The tests fail if a hand is listed twice, sits in both lists, or
breaks the nesting rule.

---

## Testing

43 tests across six files:

| File | What it checks |
|---|---|
| `hands.test.ts` | 169 classes (13 / 78 / 78), grid placement, inverse mapping, input normalization, bad input |
| `ranges.test.ts` | Every shorthand form, reversed ranges, typo detection, duplicates |
| `seats.test.ts` | Seats for 2–9 players, BB always last, seats that act before you |
| `charts.test.ts` | Every hand is real, nesting, range widths, a chart for every possible spot |
| `decide.test.ts` | AA/72o in every spot, 17 known answers, impossible spots rejected, reasons |
| `app.test.tsx` | Clicking through the UI gives the same answer as `decide()`; raise flow; keyboard grid |

---

## Bot simulation

`sim/` will play millions of hands between a bot that follows PokerEV's charts and a set of basic bots
(random, calling station, maniac, tight, position-blind), and measure the win rate in **bb/100** (big
blinds won per 100 hands) with confidence intervals. It imports the app's own `decide()` and charts, so
it tests exactly the code the app ships. Progress and results are logged in
[`docs/EXPERIMENTS.md`](docs/EXPERIMENTS.md).

```bash
npm run sim -- --list                          # available experiments
npm run sim -- e0b-rotation-mirror            # run one: prints bb/100 with 95% CIs, saves a summary
npm run sim -- e0c-variance --duplicate off --raw  # override duplicate; save every hand's result
```

| Stage | Status |
|---|---|
| S0 scaffold: runner, config format, Node test setup | Done |
| S1 cards, seeded random numbers, hand evaluators | Done |
| S2 game engine: betting rules, side pots, showdown | Done |
| S3 bots | Done |
| S4 fairness check: PokerEV vs itself breaks even | Done: passes |
| S5 experiments and results | Done (see Results) |
| S6 why the charts lost E3 | Done (see Results) |

**Hand evaluator.** Showdowns use a fast 7-card evaluator. One pass over the cards builds 13-bit rank
masks (per suit, and "rank held at least 1/2/3/4 times"); the hand category then falls out of those
masks with two small lookup tables, with no sorting and no allocation. It scores about **60M hands/s**
on one core of an Apple M4. Every result is a single number where bigger means better, so comparing hands
is one subtraction. It's checked against a deliberately simple **oracle** that scores all 21 five-card
subsets the obvious way:

- all 2,598,960 five-card hands give the exact textbook category counts, and both evaluators agree on every one
- they produce exactly 7,462 distinct hand strengths, the known number
- all 133,784,560 seven-card hands give the exact textbook counts (`npm run sim:verify`)
- fast = oracle on 10M random seven-card hands
- equity spot checks by exact enumeration of every board: AA vs KK, AKs vs QQ, AKo vs 22

**Game engine.** No-Limit Hold'em with blinds of 0.5/1 BB and every stack reset to 100 BB each hand,
in whole chips (1 BB = 100, so nothing gets rounded). Bet sizes come from a small menu: open 2.5 BB
(3 BB from the SB, +1 BB per limper), 3-bet 3× in position or 4× from the blinds, 4-bet all-in, and
postflop half pot, pot or all-in. Inside that menu the real rules apply: minimum raises, an all-in
smaller than a full raise doesn't reopen the betting, uncalled bets come back, side pots, split pots
and the odd chip. A bot only ever sees a `PlayerView` (its own cards, the board so far, chips and the
public action history), never the deck. The tests check that on every decision, that chips are
conserved over 1M random hands at every table size, and that splitting a run across 1, 2 or 8
threads gives identical results. Speed on an Apple M4: **145k–454k hands/s on one core, 0.7–1.9M
hands/s on all ten** (`npm run sim:bench`).

**Bots.**

| Bot | Preflop | After the flop |
|---|---|---|
| PokerEV | The app's own `decide()` and charts, plus glue rules for the spots the app doesn't answer | Shared rule |
| Top-X% | Same structure as PokerEV, but one set of ranges for every seat (the E3 control) | Shared rule |
| Top-X% by seat | PokerEV with each chart's size kept, but filled from Top-X%'s hand order (E5) | Shared rule |
| Rock | Top 10% of hands; raises them first in, only calls facing a raise | Shared rule |
| Calling station | Never folds, never raises | Same |
| Maniac | Always raises | Always bets or raises |
| Random | A random legal action | Same |

The **shared postflop rule** is deliberately simple (bet two pair or better for value, bet or call top
pair, call cheap draws, c-bet the flop as the preflop raiser, otherwise check or fold), so the
comparison between PokerEV and Top-X% comes down to preflop. A test checks that the PokerEV bot does
exactly what `decide()` says on all 26,364 spot-and-hand combinations the app answers.

**The simulation adds rules the app doesn't show.** The app only answers "folded to me" and "facing
one raise". A full game also has limpers, 3-bets after you open, and raises with callers. Those spots
use written, frozen glue rules ([`sim/agents/glue/rules.md`](sim/agents/glue/rules.md)), and every
result reports how many decisions came from the app's charts and how many from glue.

**Fairness check (E0).** Before any real result, PokerEV plays copies of itself, 1M hands
heads-up and 1M at 6-max. With seats rotating every hand, identical bots must break even:
+0.50 bb/100 heads-up (95% CI −1.74 to +2.74) and +1.07 at 6-max (−0.85 to +3.00). Both pass. With
duplicate dealing every replayed deck must come out exactly 0, and all 666,667 do. Two findings
from E0 shape the next stage:
- **Duplicate dealing helps less than expected.** It cut the variance 1.2–3.2×, depending on how
  alike the two bots play.
- **The button isn't the best seat** in self-play, probably because the shared postflop rule
  ignores position. Details in [`docs/EXPERIMENTS.md`](docs/EXPERIMENTS.md).

**Randomness** is a seeded sfc32 generator with an unbiased Fisher–Yates shuffle, never `Math.random`,
so any run can be replayed exactly from its seed. Each hand gets its own stream derived from
(run seed, hand number), so results don't depend on which worker plays which hand.

The simulator runs TypeScript with [`tsx`](https://tsx.is), because plain Node can't load the app's
extensionless and JSON imports.

---

## Results

**Claim.** Played by a bot, PokerEV's charts beat every basic opponent by a wide margin. But
against a control that's identical except for using **one range for every seat**, the position-aware
charts **lose 2.2 bb/100**. Sizing ranges by position earns chips; the charts' choice of hands gives
it back, under this simulator's simple postflop play.

**Against basic bots** (10M hands per matchup, duplicate dealing, 95% CIs):

| Opponent | Heads-up bb/100 | 6-max bb/100 (vs 5 copies) | Glue share (HU / 6-max) |
|---|---|---|---|
| Random | +208.5 ±1.8 | +305.6 ±2.7 | 32% / 57% |
| Calling station | +479.5 ±0.9 | +2,112.8 ±6.0 | 50% / 83% |
| Maniac | +47.4 ±1.4 | +266.0 ±3.0 | 31% / 68% |
| Rock (top 10%) | +42.8 ±0.4 | +13.0 ±0.4 | 0% / 3% |

"Glue share" is how many of PokerEV's preflop decisions came from the simulation's extra rules rather
than the app's charts. Against limp-heavy and raise-heavy bots, most of the result is the glue's; the
Rock matchups test the charts themselves.

**The headline: position awareness (E3).** Three PokerEV bots and three Top-X% bots at 6-max,
compared on the same cards. Top-X% has the same glue and postflop rule, with one range for every seat,
calibrated to play as many hands (23.7%).

![PokerEV minus Top-X% by seat](analysis/figures/e3_position_by_seat.png)

PokerEV − Top-X%: **−2.18 bb/100, 95% CI [−2.85, −1.51]**. It gains on the button (+7.7) and in the
small blind (+4.9), where the charts are wider, and loses in the lojack (−10.8) and big blind (−10.2),
where they're tighter or call wider.

**Why they lost (E5).** My first explanation was that the bots' postflop rule ignores position, so
there was nothing for position-aware charts to collect. **That was wrong.** I reran E3 with a postflop
rule that does use position. It made the button the best seat (from 2 bb/100 behind the lojack to 15
ahead), and the charts still lost by about as much. Splitting the gap in two shows why:

![What the charts are worth under three postflop rules](analysis/figures/e5_postflop.png)

| bb/100, 95% CI | Shared rule | Rule that uses position |
|---|---|---|
| PokerEV − Top-X% (E3 again, new decks) | −1.54 ±0.66 | −1.49 ±0.61 |
| **Sizing** ranges by position | **+3.07 ±0.54** | **+2.03 ±0.50** |
| The charts' **choice of hands** at those sizes | **−3.37 ±0.58** | **−2.35 ±0.53** |

So **position awareness does pay here**: playing more hands in late seats and fewer in early ones is
worth 2 to 3 bb/100. What costs PokerEV is *which* hands fill those ranges,
which gives all of that back. (The two parts come from separate tables and add up to about 1.2 bb/100
more than the total, so read them as directions and rough sizes.) Top-X% takes hands in
order of raw equity against a random hand; the charts give up some of those for others.

**Which hands (E6).** Opens, 3-bets and calls each cost PokerEV about 0.6 to 1.6 bb/100, whether that
part of the charts is added to the equity-order bot or removed from PokerEV. No single part is to blame:

![What each part of the charts' hand choice is worth](analysis/figures/e6_hand_choice.png)

Split by hole cards instead, the loss has a clear home: **pairs from 22 to TT cost 3.9 bb/100**, more
than the whole 3.4 gap. Offsuit aces cost another 1.0, while suited aces (+1.0) and other suited hands
(+1.1) earn chips. It isn't evidence that the
charts misplay pairs in real games.

**Do the bots just fold pairs too easily (E7)? No.** The postflop rule folds a pair below the board's
top card to any bet, so I let every bot call one bet with those pairs. The pair loss should have
halved if that were the cause. It grew from 4.3 to **7.7 bb/100**:

![Loss with pairs 22 to TT under three rules](analysis/figures/e7_pairs.png)

The charts see more flops with these pairs, so a rule that pays off more bets with them costs PokerEV
more. That points at the preflop choice (calling with a pair instead of 3-betting or folding it), which
is the next thing to test. A more skilled rule than "call one bet" might still help pairs.

**How to reproduce** (about 20 minutes on 10 cores):

```bash
npm run sim -- e1-hu
npm run sim -- e2-6max
npm run sim -- e3-position --raw
npm run sim -- e0b-rotation-mirror --raw
npm run sim -- e5-seats
npm run sim -- e5a-postflop --raw
npm run sim -- e5b-widths --raw
npm run sim -- e5c-hands --raw
npm run sim -- e6-hands
npx tsx sim/tools/diagnose-hands.ts   # the split by hole cards
npm run sim -- e7-pairs
npx tsx sim/tools/pair-loss.ts
npm run analysis
```

Every run is seeded, so results are identical on any machine. Full tables, all seven figures and the
bootstrap check are in [`analysis/RESULTS.md`](analysis/RESULTS.md); every run, including the ones
that failed, is in [`docs/EXPERIMENTS.md`](docs/EXPERIMENTS.md).

**What didn't work as planned:**
- **E3's hypothesis was rejected, and so was my first explanation for it** (above).
- **Duplicate dealing cut variance far less than the 2–5× expected:** 1.2× for very different bots,
  up to 3.2× for similar ones.
- **The planned mirror test couldn't fail** as written, and was redesigned before it ran.
- **I expected PokerEV might lose to the maniac.** It won, while winning chips in only 4% of hands.

---

## Roadmap

- [x] **Bot simulation:** stages S0–S5 done; results above.
- [x] **Why the charts lost E3:** not the postflop rule; the choice of hands.
- [x] **Which hands cost the charts:** opens, 3-bets and calls all do; by hole cards, mostly pairs 22–TT.
- [x] **Do the bots fold pairs too easily?** No: calling more with them makes the loss bigger.
- [ ] **Pairs before the flop:** 3-bet 77–TT and fold small pairs instead of calling, and see how much of the loss goes.
- [ ] Facing a 3-bet, and limped pots.
- [ ] Stack-depth variants (40bb, 200bb).
- [ ] Mixed-frequency cells (show "raise 60%").
- [ ] Optional light "day felt" theme.
- [ ] Installable offline app (PWA).
- [ ] Continuous integration: tests and build on every push.

---

## Disclaimer

PokerEV is an educational tool. It gives general strategy for study, not a guarantee of winning.
Using any assistance while playing may break the rules of online poker sites, so check the site's
terms before using it at a real table. Play responsibly.

## Credits

- Chart layout inspired by the public preflop charts at [PokerSkill](https://www.pokerskill.com/charts/). The ranges here are written independently.
- Fonts: Bodoni Moda, Public Sans and IBM Plex Mono, all under the SIL Open Font License.

## License

MIT. See [LICENSE](LICENSE).
