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
