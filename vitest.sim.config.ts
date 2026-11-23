import { defineConfig } from "vitest/config";

/** Simulator tests: Node environment, separate from the app's browser-style tests. */
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["sim/tests/**/*.test.ts"],
    testTimeout: 30_000,
  },
});
