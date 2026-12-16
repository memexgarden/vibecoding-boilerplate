import { fork, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import process from "node:process";
import { buildCommands } from "../e2e/project.ts";
import { scenario } from "../performance.project.mjs";
import { journey } from "./journey.mjs";

const { chromium } = createRequire(
  new URL("../../client/package.json", import.meta.url),
)("@playwright/test");
export const widths = [1280, 390];
export const repeats = 5;
export const phases = ["open", "expand", "collapse", "scroll", "return"];

export async function measure(emit) {
  for (const { executable, args } of buildCommands) {
    execFileSync(executable, args, {
      stdio: "inherit",
      env:
        scenario.path === "/components"
          ? { ...process.env, BUILD_COMPONENT_GALLERY: "1" }
          : process.env,
    });
  }
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  socket.close();
  await once(socket, "close");
  const app = fork("testing/e2e/start-app.ts", [String(port)], {
    env: { E2E_APP_ROOT: process.cwd() },
  });
  const exit = once(app, "exit");
  let browser;
  try {
    const ready = await Promise.race([
      once(app, "message", { signal: AbortSignal.timeout(60000) }),
      exit.then(() => null),
    ]);
    if (ready?.[0] !== "listening") {
      throw new Error("Local benchmark server failed to start");
    }
    browser = await chromium.launch();
    for (let repeat = 1; repeat <= repeats; repeat++) {
      for (const width of widths) {
        const { index, samples } = await journey(
          browser,
          "http://127.0.0.1:" + port,
          width,
        );
        for (const phase of phases) {
          emit({ width, repeat, index, phase, metrics: samples[phase] });
        }
      }
    }
  } finally {
    if (app.connected) {
      app.disconnect();
    }
    await browser?.close();
    const timeout = setTimeout(() => app.kill("SIGKILL"), 10000);
    try {
      await exit;
    } finally {
      clearTimeout(timeout);
    }
  }
  const [code, signal] = await exit;
  if (signal || code !== 0) {
    throw new Error(`Benchmark server shutdown failed: ${signal ?? code}`);
  }
  return browser.version();
}
