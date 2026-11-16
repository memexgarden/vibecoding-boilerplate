import { defineConfig } from "@playwright/test";
import baseConfig from "./playwright.config.js";

const webServer = baseConfig.webServer;
if (!webServer || Array.isArray(webServer)) {
  throw new Error("Screens need one browser test server.");
}

// The screenshots for the UI review. `pnpm run ui:screens` runs this config;
// `pnpm run test:browser` does not, because each `.screens.ts` file only
// takes pictures and checks nothing.
export default defineConfig({
  ...baseConfig,
  webServer: {
    ...webServer,
    command: webServer.command.replace(
      "vite build ",
      "vite build --mode screens ",
    ),
  },
  testMatch: "**/*.screens.ts",
  outputDir: ".browser-test/screens-results",
});
