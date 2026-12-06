import { availableParallelism } from "node:os";
import { defineConfig, devices } from "@playwright/test";
import type { BrowserTestOptions } from "./src/features/core/tests/browser/browser-test.js";
import {
  BACKEND_ORIGIN,
  FRONTEND_ORIGIN,
  FRONTEND_PORT,
} from "./src/features/core/tests/browser/origins.js";

/** The build that the browser tests load. Git ignores this directory. */
const BUILD_DIRECTORY = ".browser-test/dist";

// Specs that render static routes without needing a backend or writing shared
// files can run each test in parallel without binding BACKEND_PORT.
// `screen-capture.spec.ts` uses Playwright's built-in `test` (no backend) and
// writes `.browser-test/screens/request.json`, so it stays in `chromium` where
// tests within one file stay serial.
const STATIC_SPECS = [
  "**/component-library.spec.ts",
  "**/containers.spec.ts",
  "**/sortable-list.spec.ts",
  "**/audio-rendering.spec.ts",
  "**/coss-css.spec.ts",
];

// Cap concurrent Chromium workers so large or containerized runners do not
// launch dozens of browsers at once and exhaust memory or PID limits.
const MAX_BROWSER_WORKERS = 4;

export default defineConfig<BrowserTestOptions>({
  workers: Math.min(
    MAX_BROWSER_WORKERS,
    Math.max(1, Math.floor(availableParallelism() / 2)),
  ),
  // The build checks are in `core/tests/browser/`. The whole features
  // directory stays the root, so that a project that keeps its old
  // `black-box-tests/*.spec.ts` files still runs them.
  testDir: "src/features",
  testMatch: "**/*.spec.ts",
  outputDir: ".browser-test/results",
  reporter: "list",
  use: {
    baseURL: FRONTEND_ORIGIN,
    // A failed test leaves a trace in the output directory, to open with
    // `pnpm --filter client exec playwright show-trace <file>`.
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      testIgnore: STATIC_SPECS,
      // Backend specs share BACKEND_PORT and wait on the port lock when several workers start at once.
      timeout: 60_000,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "chromium-static",
      testMatch: STATIC_SPECS,
      fullyParallel: true,
      use: { ...devices["Desktop Chrome"], needsBackend: false },
    },
  ],
  webServer: {
    // Build the frontend with the backend's origin in it, then serve the
    // files as a static host does.
    command: `vite build --outDir ${BUILD_DIRECTORY} && vite preview --outDir ${BUILD_DIRECTORY} --host 127.0.0.1 --port ${FRONTEND_PORT} --strictPort`,
    env: { VITE_API_BASE_URL: BACKEND_ORIGIN },
    url: FRONTEND_ORIGIN,
    reuseExistingServer: false,
  },
});
