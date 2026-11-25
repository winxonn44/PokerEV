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
