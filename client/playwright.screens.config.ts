import { defineConfig, devices } from "@playwright/test";
import baseConfig from "./playwright.config.js";

// The screenshots for the UI review. `pnpm run ui:screens` runs this config;
// `pnpm run test:browser` does not, because each `.screens.ts` file only
// takes pictures and checks nothing.
export default defineConfig({
  ...baseConfig,
  workers: 1,
  testDir: "src/features",
  testMatch: "**/screens/*.screens.ts",
  outputDir: ".browser-test/screens-results",
  // Override baseConfig.projects so chromium-static's testMatch does not pull
  // browser spec files into `pnpm run ui:screens`.
  projects: [
    {
      name: "chromium",
      // 0.75 makes a 1280 x 720 viewport a 960 x 540 PNG. A screen with
      // `scale: 1` takes CSS pixels, which the browser draws again at 1.
      use: { ...devices["Desktop Chrome"], deviceScaleFactor: 0.75 },
    },
  ],
});
