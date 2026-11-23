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
