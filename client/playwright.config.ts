import { availableParallelism } from "node:os";
import { defineConfig, devices } from "@playwright/test";
import { resolveLocalWorkers } from "./build/local-workers.ts";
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
  "**/core/tests/browser/component-library.spec.ts",
  "**/core/tests/browser/containers.spec.ts",
  "**/core/tests/browser/sortable-list.spec.ts",
  "**/core/tests/browser/responsive-dialog.spec.ts",
  "**/core/tests/browser/audio-rendering.spec.ts",
  "**/core/tests/browser/coss-css.spec.ts",
];

// Cap concurrent Chromium workers so large or containerized runners do not
// launch dozens of browsers at once and exhaust memory or PID limits.
const MAX_BROWSER_WORKERS = 4;
const localBrowserWorkers = resolveLocalWorkers();

export default defineConfig<BrowserTestOptions>({
  workers: Math.min(
    MAX_BROWSER_WORKERS,
    localBrowserWorkers ?? Math.max(1, Math.floor(availableParallelism() / 2)),
  ),
  // The build checks are in `core/tests/browser/`. The whole features
  // directory stays the root, so that a project that keeps its old
  // `black-box-tests/*.spec.ts` files still runs them.
  testDir: "src/features",
  testMatch: "**/*.spec.ts",
  outputDir: ".browser-test/results",
  reporter: [["list"], ["./build/playwright-timings.ts"]],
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
      // Backend specs share BACKEND_PORT, so keep this project serial to avoid
      // port contention and protect legacy project specs that do not use the lock.
      workers: 1,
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
    env: { VITE_API_BASE_URL: BACKEND_ORIGIN, BUILD_COMPONENT_GALLERY: "1" },
    url: FRONTEND_ORIGIN,
    reuseExistingServer: false,
  },
});
