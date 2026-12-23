# Experiment log

Every simulator checkpoint and run goes here: what was tried, what was expected, what happened.
Failed runs and wrong guesses stay in the log.

Format per entry: date · checkpoint or run ID · commit · what changed · expected · measured · notes.

---

## 2026-11-22 · S0 · scaffold

**Built:** `sim/` folder, `tsx` runner, experiment config format (`sim/experiments/config.ts`) with
validation, the `e0-mirror` config, a stub runner (`npm run sim`), a separate Node test config
(`vitest.sim.config.ts`), and 6 tests.

**Checked:**
- Plain Node 26.13 can't load the app's engine: `ERR_UNSUPPORTED_DIR_IMPORT` on `src/charts`
  (extensionless folder import), as the plan predicted. `tsx` 4.23 loads it, including the JSON charts.
- The simulator runs the app's own `decide()`: 20 charts load and BTN AKs gives `raise`.
- `npm run sim -- e0-mirror --hands 10` prints the summary; `--json` prints it as JSON.

**Notes:**
- npm 11 blocks two install scripts by default: esbuild's postinstall (only checks its platform
  binary; `tsx` works without it) and fsevents (optional macOS file watching). Both left blocked.
- The runner deals no hands yet. The game engine is S2.
- Node is now 26.13 (Homebrew updated it from 24.5 since the app was built). Every run summary records the Node version, so results stay comparable.

**Next:** S1, cards, seeded RNG, and the slow (oracle) and fast hand evaluators.

---

## 2026-11-23 · S1 · cards, RNG, evaluators

**Built:** `sim/engine/` with `cards.ts` (card = rank·4 + suit), `rng.ts` (sfc32 + Fisher–Yates,
per-hand seeds), `handValue.ts` (one number per hand, bigger = better), `evaluatorSlow.ts` (oracle:
best of all 5-card subsets), `evaluator.ts` (fast: rank bitmasks + two 8 KB tables), `equity.ts`
(exact and Monte Carlo). `sim/tools/verify-evaluator.ts` (`npm run sim:verify`) and 26 tests.

**Expected (written in the plan before building):** exact 5- and 7-card category counts; fast = slow
everywhere; AA vs KK ≈ 82%, AKs vs QQ ≈ 46%, AKo vs 22 ≈ 47–48%; 10–50M evaluations/s.

**Measured (Apple M4, Node 26.13, one core):**
- All 2,598,960 five-card hands: every category count exact, fast = slow on every hand, 7,462
  distinct hand strengths (the known number).
- All 133,784,560 seven-card hands: every category count exact. **53–60M hands/s.**
- Fast = slow on 10,000,000 random 7-card hands (seed 20261123): 0 mismatches (26.5 min wall time, see notes; ≈2.5 min in the foreground).
- Exact equity over all 1,712,304 boards (≈125 ms each):

  | Matchup | Exact | Monte Carlo, 1M boards |
  |---|---|---|
  | A♠A♥ vs K♦K♣ | 81.26% | 81.27% |
  | A♠K♠ vs Q♥Q♦ | 46.21% | 46.27% |
  | A♠K♦ vs 2♥2♣ | 46.96% | 46.92% |

**Notes:**
- AKo vs 22 came out 46.96%, just under the plan's "47–48%" guess. That guess was loose; the exact
  number is the reference now, and the test band is 46.5–48.5%.
- **The first shuffle was 13× too slow.** A 1M-shuffle test took 63 s. Cause: `2^32 % n` on every
  `int(n)` call is a floating-point modulo when n changes each call (it does in Fisher–Yates).
  Switched to Lemire's multiply-shift method, which only divides on the rare rejection path:
  2.9 µs → 0.2 µs per deck. The sim test suite went from 71 s to 6 s.
- The 10M run took 26.5 min, but that was the machine, not the code: the process got only ~4 min of
  CPU in its first ~12 min (it ran as a background task while the Mac was idle). Re-timed in the
  foreground on AC power: 1M hands in 14.5 s, so 10M ≈ 2.5 min, and only 92 MB of memory. No fix
  needed. `sim:verify` now prints progress every 1M hands. Lesson for S4+: time runs in the
  foreground on AC power, and log CPU time next to wall time.
- The 7-card full enumeration stays out of `npm run sim:test` (2.5 s, but it's a separate tool);
  the 5-card exhaustive checks are in the tests.

**Next:** S2, betting rules, side pots, the game loop and `PlayerView`.

---

## 2026-11-24 · S2 · rules, pots, game loop, PlayerView

**Built:** `sim/engine/rules.ts` (seat order, blinds, legal actions, bet-size menu),
`pots.ts` (uncalled-bet refund, side pots, split pots, odd chip), `game.ts` (one hand, start to
finish), `view.ts` (`PlayerView`, the only thing a bot sees). `sim/agents/` with the `Agent`
interface and the two simplest bots (random, station). `sim/experiments/batch.ts` and `worker.ts`
(worker threads, through tsx). `npm run sim:bench`. 21 tests.

**Design choices:**
- The engine plays one hand with bots listed in the app's seat order. Rotating seats is S4.
- Cards come from fixed deck slots (position p gets cards 2p and 2p+1, then the board), so the same
  deck replayed with seats rotated gives each seat the same cards. That's what duplicate dealing needs.
- The bet-size menu is an engine rule: `legal.raises` lists exact "raise to" amounts. It also caps raise
  wars (after the 3-bet, only all-in).
- 3-bet size follows the app: 3× in position, 4× from the SB or BB.
- Bots get their own seeded random stream per hand, separate from the deck's.

**Expected:** rule scenarios pass; chips conserved over 1M random hands; identical results with 1, 2
and 8 workers; 100k–500k hands/s per core.

**Measured (Apple M4, Node 26.13, AC power, foreground, `npm run sim:bench`):**

| Setup | 1 core | 10 workers | Actions/hand | Showdown |
|---|---|---|---|---|
| Heads-up random | 454k/s | 1,937k/s | 5.0 | 26% |
| 6-max random | 271k/s | 1,205k/s | 10.5 | 85% |
| 6-max station | 145k/s | 661k/s | 26.0 | 100% |
| 9-max random | 211k/s | 983k/s | 13.5 | 96% |

- Rule scenarios all pass: heads-up blind order, BB option, walks, menu sizes, short all-in doesn't
  reopen, a full-raise all-in does, three-way side pots, split pot, odd chip, uncalled bet.
- Chips conserved on 1M random-bot hands (125k at each table size from 2 to 9), plus 100k hands with
  random short stacks to reach side pots and short all-ins.
- 1, 2 and 8 slices played in reverse, and 2 and 8 real worker threads: identical results and hash.
- No `PlayerView` across 16k hands contains another seat's cards or an undealt board card.

**Notes:**
- **With equal 100 BB stacks a short all-in can't happen.** Every player still in a street has the
  same chips behind, so any all-in is a full raise or a call. `playHand` takes optional starting
  stacks so the tests can reach the rule anyway; the experiments always use 100 BB.
- 10 workers give about 4.3×, not 10×: the M4 has 4 performance and 6 efficiency cores, and each
  worker pays a start-up cost (loading tsx). Fine for E0–E3: ~20M hands is under a minute.
- No profiling or optimization was needed: speed is inside the planned range, so I left the clear
  version.
- One of my scenario tests was wrong, not the engine: I expected a re-raise to be offered when
  nobody left could call it. The engine correctly offers none. The test was removed.

**Next:** S3, the PokerEV bot (the app's `decide()` plus glue rules), the shared postflop rule, and
the other basic bots.

---

## 2026-11-27 · S3 · bots

**Built:** in `sim/agents/`:
- `pokerev.ts`: the app's `decide()` and charts for the first decision, and glue for the rest
- `topx.ts`: the E3 control
- `rock.ts`, `maniac.ts`; random and station already existed from S2
- `postflop.ts`: the shared postflop rule
- `preflop.ts`: reads the preflop spot from the public history, and the glue that's shared
- `actions.ts`: helpers that turn an intent into a legal action
- `handRank169.ts` and `.json`: a fixed order of the 169 hands, built by `sim/tools/build-hand-rank.ts`
- `glue/vs3bet.json` and `glue/rules.md`

Other changes:
- The registry now makes a fresh bot per batch, so decision counters don't leak between runs.
- Batches count VPIP, PFR and decision sources.
- 32 tests.

**Hand order:** equity against one random hand, 400k boards per hand, seed 169. AA 85.1%, KK 82.4%,
QQ 79.9%; worst 62o 34.1%, 42o 33.3%, 32o 32.3%. These match published values.

**Gaps the plan's glue table didn't cover**, filled with written rules (all in `glue/rules.md`):
- **SB with limpers.** "The chart one seat earlier" would give the SB the BTN chart, which is *wider*
  (47.8% vs the SB's 42.1%), not tighter. The SB uses the CO chart instead.
- **BB with limpers:** the plan's SB-limp rule (raise the BB-vs-SB list) for any limped pot; heads-up,
  the BB-vs-BTN list.
- **Cold 3-bet** (two raises before my first action) and **squeezed after calling**: jam QQ+/AK,
  fold the rest. The engine reaches both, so they need a rule.
- **Top-X% facing a raise** wasn't defined. To be a fair "PokerEV minus position" control it uses the
  same structure and the same later glue, with seat-independent ranges. Defaults are the means of
  PokerEV's own charts: open 33.9%, 3-bet 5.6%, call 16.9%. E3 will set `open` from PokerEV's measured VPIP.

**Glue frozen** (v1): `vs3bet.json` and the rule table are committed with this checkpoint, and a test pins the lists.

**Expected (set in the plan before building):** adapter = `decide()` on every spot; Rock VPIP ≈ 10%;
Station PFR = 0.

**Measured:**
- Adapter = `decide()` on all 26,364 spot-and-hand combinations (2–9 players × seat × raiser × 169
  hands), including the menu sizes. A deliberate bug (chart "call" → fold) made it fail on the
  first mismatching spot, so the test really checks something.
- Six copies at 6-max, 100k hands each, one core:

  | Bot | VPIP | PFR | Hands/s |
  |---|---|---|---|
  | PokerEV | 23.7% | 17.3% | 162k |
  | Top-X% | 24.7% | 17.7% | 213k |
  | Rock | 9.1% | 7.0% | 263k |
  | Station | 83.3% | 0% | 143k |
  | Maniac | 100% | 50% | 293k |
  | Random | 60.5% | 23.6% | 263k |

- PokerEV by seat (LJ→BB): 19.2, 23.1, 26.3, 27.5, 16.9, 29.2% VPIP. In the first seat it opens
  19.2%, matching the LJ chart's 19.3%.

**Notes:**
- Rock's 9.1% is under 10% because the BB at a table of rocks usually gets a walk (4% VPIP there);
  every seat that can open plays 10.0–10.2%.
- Station's 83.3% is exactly 5/6: everyone limps and the BB checks its option.
- Maniac's PFR is 50%, not 100%: open, 3-bet and all-in take three of six seats, then nobody left
  may raise.
- Only the Rock and Station bands were predicted before building; the PokerEV, Top-X% and Maniac
  bands in the tests are measured baselines that guard against regressions, not predictions.
- In a quick mixed 6-max table (PokerEV always first to act, a maniac behind it), 16% of PokerEV's
  decisions were glue, mostly facing the maniac's 3-bets. Glue share will be reported with every result.

**Next:** S4, duplicate dealing with seat rotation, the stats (bb/100 with 95% CI), and the E0 mirror match.

---

## 2026-11-28 · S4 · duplicate dealing, stats, E0

**Built:**
- `batch.ts` has three seating modes:
  - `fixed`: each bot always sits in the same seat.
  - `rotate`: a fresh deck each hand, and every bot moves one seat per hand.
  - `duplicate`: each deck is replayed once per seat, with the bots rotated through every seat.
- In duplicate, cards belong to seats and bots get a fresh random stream for each replay, so it cancels card luck but not a random bot's own choices.
- `stats.ts`: bb/100 with a 95% CI (normal approximation; the unit is the duplicate set when duplicating), σ per 100 hands, and the paired difference between two bots for E3.
- `run.ts`: real runs.
  - Plays each table on worker threads and prints bb/100 and CI per bot, bb/100 by seat, VPIP/PFR and the glue share.
  - Applies the config's `check` and saves a summary to `sim/results/summary/`.
  - `--raw` saves every set's result for bootstrap checks in S5.
  - New flags: `--workers`, `--duplicate on|off`, `--no-save`.
- Configs: optional `check` (`exact-zero`, `ci-contains-zero`). 9 tests.

**A flaw in the plan's E0, caught before running.** The plan's E0 used duplicate dealing with
identical bots and required "the 95% CI contains 0". That can't fail. PokerEV is deterministic, so
the replays of a deck are the same hand with the names moved around, and every set totals exactly 0
with zero variance. E0 became:
- **E0a duplicate mirror:** must be *exactly* 0 on every set. This checks the replay machinery.
- **E0b rotating mirror:** fresh deck every hand, seats rotate; the 95% CI must contain 0. This is the real fairness test, and it measures σ.
- **E0c and E0d:** duplicate's variance reduction, measured on matchups without PokerEV. It can't be measured on a mirror.

Hypotheses were written into each config before it ran. E0d was added after E0c's result, and its config says so.

**Results** (1M hands per table; Apple M4, 10 workers, Node 26.13, **on battery**, commit 7a321c2 plus uncommitted S4 changes):

| Run | Table | Result | Check |
|---|---|---|---|
| E0a | heads-up, 500,000 sets | every set exactly 0 | **PASS** |
| E0a | 6-max, 166,667 sets | every set exactly 0 | **PASS** |
| E0b | heads-up | slot 0: +0.50 bb/100, CI [−1.74, +2.74]; σ 114.2 | **PASS** |
| E0b | 6-max | slot 0: +1.07, CI [−0.85, +3.00]; all six slots' CIs contain 0; σ ≈ 98 | **PASS** |

**The engine passes the fairness test.** Identical bots break even, so the other experiments can be trusted.

**bb/100 by seat in the mirror (E0b, 6-max):** LJ +21.6 · HJ +22.2 · CO +20.9 · BTN +20.5 · SB −16.0 · BB −69.1.
Heads-up: BTN +56.5, BB −56.5.
- **Part of my E0b hypothesis was wrong: the button doesn't win the most.** The four non-blind
  seats earn about the same (E0a, same thing without noise: LJ +23.8, HJ +21.0, CO +20.7, BTN +19.8).
- Likely cause: the shared postflop rule ignores position. Being last to act is worth nothing to a
  bot that doesn't use it, so the button's wider opening range only adds weaker hands.
- **This matters for E3:** with this postflop rule, all of PokerEV's positional value has to come from
  its preflop ranges. Not a bug as far as I can tell (S2 tests the postflop order), but worth a
  deliberate check in S5.

**Duplicate's variance reduction (E0c, E0d), σ in bb per 100 hands:**

| Matchup | Table | Rotate | Duplicate | σ ratio | Variance ratio |
|---|---|---|---|---|---|
| Rock vs Station | heads-up | 130.7 | 120.6 | 1.08× | 1.17× |
| Rock vs Station | 6-max | 573.6 | 504.8 | 1.14× | 1.29× |
| Top-X% vs Rock | heads-up | 44.8 | 33.3 | 1.35× | 1.81× |
| Top-X% vs Rock | 6-max | 102.6 | 57.1 | 1.80× | 3.23× |

- **Below the plan's estimate.** The plan says "2–5× lower variance" in one place and "cut σ by
  2–5×" in another. Only the similar pair at 6-max reaches it, and only in variance.
- **Duplicate works when the bots play alike.** It cancels card luck only if both bots do roughly the
  same thing with the same cards. Rock folds 90% and Station plays everything, so swapping their
  cards barely swaps the outcomes. The mirror is the other extreme: total cancellation.
- **For sample sizes:** the variance ratio is the saving in hands. E1 (PokerEV vs very different
  bots) gets little from duplicate, but its effects are huge (Rock vs Station: ±2.4 on +237), so 1M
  hands is plenty. E3 (PokerEV vs Top-X%, the most alike pair) should gain the most; measure its
  paired-difference σ before fixing its hand count.

**Speed** (on battery, so only indicative): 0.6–1.6M hands/s on 10 workers. E0a/E0b took about 3 s per million-hand run.

**Notes:**
- Rock vs Station heads-up: the BB seat wins +141 bb/100, because the station limps every button and the rock raises its big hands.
- Raw per-set results are in `sim/results/raw/` (146 MB, gitignored) for S5's bootstrap check.

**Next:** S5, experiments E1–E3, a bootstrap check of the CI method, figures, and the write-up.

---

## 2026-12-03 · S5 · E1, E2, E3

**Built:**
- Paired comparison (`compare` in a config). For each duplicate set and each seat, A's average
  result in that seat minus B's, on the same cards. Kept in whole chips so it's exact across workers.
- Per-config Top-X% settings (`topx`).
- Per-bot share of hands won, and slot 0's results by seat.
- `sim/tools/calibrate-topx.ts`.
- `analysis/` (Python): `report.py` builds the bootstrap check, four figures and `RESULTS.md`
  (`npm run analysis`). `pyproject.toml` pins numpy 2.4.6, pandas 3.0.3, matplotlib 3.11.0,
  scipy 1.18.0, the versions in the existing Anaconda Python 3.14.6. Nothing was installed.
- 7 tests.

**Fixed before running:** 10M hands per table for every run, written in the configs with each
hypothesis, before any of them ran. No trial run, so no early look at results.

**Top-X% calibration** (before E3, on VPIP only): PokerEV plays 23.72% of hands in 6-max
self-play. Top-X% matches it best with `open` 31.37%, giving 23.68%. The default 33.9% gave 24.73%.

**A bug found while running E3:** the comparison's sums of squares passed 2^53, and the S4 exactness
guard stopped the run before it reported anything. I had scaled the overall difference by 18 where 3
was enough; fixed, rerun. The guard did its job.

### E1: heads-up (10M hands each, duplicate)

| Opponent | PokerEV bb/100 | 95% CI | Hands won | Glue share |
|---|---|---|---|---|
| Random | +208.46 | [+206.65, +210.28] | 43.0% | 31.5% |
| Calling station | +479.47 | [+478.56, +480.38] | 44.1% | 50.0% |
| Maniac | +47.35 | [+45.99, +48.71] | 3.9% | 31.0% |
| Rock | +42.80 | [+42.45, +43.15] | 83.4% | 0.0% |

- E1a ✓ (above +50).
- E1b ✓: positive, and PokerEV wins only 44.1% of hands while winning money.
- E1c: **positive**, though I'd said it could be negative. PokerEV wins chips in 3.9% of hands and
  still comes out ahead: it folds cheaply and takes the big all-in pots.
- E1d ✓.
- Against the station, half of PokerEV's decisions are glue: every time the station is on the
  button it limps, so PokerEV's BB uses the limp rule, not the app's charts.

### E2: one PokerEV against five of each bot (10M hands each, duplicate)

| Opponents | PokerEV bb/100 | 95% CI | Glue share |
|---|---|---|---|
| 5 Random | +305.58 | [+302.87, +308.29] | 56.5% |
| 5 Station | +2112.75 | [+2106.79, +2118.70] | 83.3% |
| 5 Maniac | +265.96 | [+262.94, +268.98] | 68.4% |
| 5 Rock | +12.98 | [+12.53, +13.43] | 3.0% |

- All positive, the maniacs included.
- **But glue makes most of the decisions against Random, Station and Maniac** (limpers everywhere,
  3-bets everywhere), so those three results mostly measure the glue, not the app's charts. Only the
  Rock table tests the charts (97%), and it's the smallest win.
- Against Rocks, the seats fall in the textbook order: BTN +35.9, CO +27.2, …, SB −3.1, BB −15.7.

### E3: PokerEV vs Top-X%, the headline (6-max, 3 v 3 alternating, 10M hands, duplicate)

**Hypothesis rejected.** PokerEV minus Top-X% on the same cards: **−2.18 bb/100, 95% CI [−2.85, −1.51]**.

| Seat | PokerEV − Top-X% | 95% CI |
|---|---|---|
| LJ | −10.78 | [−12.31, −9.24] |
| HJ | −4.05 | [−5.55, −2.55] |
| CO | −0.63 | [−2.14, +0.88] |
| BTN | +7.75 | [+6.26, +9.24] |
| SB | +4.86 | [+3.52, +6.21] |
| BB | −10.24 | [−11.78, −8.70] |

- In this table PokerEV played 22.3% of hands and Top-X% 24.6%. They were calibrated equal in
  self-play, but they adjust differently to each other.
- **What I checked before believing it:**
  - The sign is right: each PokerEV seat is −1.09 and each Top-X% seat +1.09.
  - The chart lookup is the app's own (S3: identical to `decide()` on 26,364 spots).
  - The bootstrap agrees with the CI (below).
- **E3b:** PokerEV gains where its charts are *wider* than one-size-fits-all (BTN, and stealing
  from the SB) and loses where they're *tighter* (LJ, HJ) or call wider (BB).
- **Likely cause: the bots' postflop play, not the charts.**
  - E0 found that under the shared postflop rule the early seats earn as much as the button, so
    loose early opens aren't punished and PokerEV's tight LJ range (19.3%) leaves money that
    Top-X%'s 31% takes.
  - In the BB, PokerEV defends wide, as real charts do, but the shared rule then folds most of those
    hands to a continuation bet, so wide defense loses.
  - This is a hypothesis for the next run, not a result.
- **What it does and doesn't say:** against opponents that play this simple, position-blind
  postflop rule, the app's position-aware preflop charts are worth −2.2 bb/100 compared with one
  well-sized range. It does **not** show the charts are wrong for real play, where acting last
  after the flop is worth a lot.

### Bootstrap check of the CI method

Percentile bootstrap, 10,000 resamples, seed 20261203, against the normal approximation the
simulator reports:

| Check | Normal 95% CI | Bootstrap 95% CI | Worst end gap |
|---|---|---|---|
| E3 PokerEV − Top-X% (per set) | [−2.85, −1.51] | [−2.84, −1.51] | 1.9% of half-width |
| E0b heads-up mirror (per hand) | [−1.74, +2.74] | [−1.73, +2.76] | 0.9% |
| E0b 6-max mirror (per hand) | [−0.85, +3.00] | [−0.88, +2.96] | 2.1% |

They agree everywhere, so the normal approximation is fine at these sample sizes.

**Speed** (on battery, indicative): 212k–720k hands/s on 10 workers. 6-max against stations is the
slowest (everyone sees every street). The full E1–E3 suite (90M hands) took about 4 minutes.

**Next (S6, stretch):**
- Test the postflop explanation for E3: a position-aware postflop rule, or E3 against opponents
  who fold more.
- E4, with rake.
- Narrow the glue's share against limp-heavy bots.
