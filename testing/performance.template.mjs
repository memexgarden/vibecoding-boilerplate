/* global window, document, performance, requestAnimationFrame, MutationObserver */
// The template's own benchmark: the component gallery. This file and its
// baseline are template-only, so no project receives them. A project
// registers its journey in testing/performance.project.mjs, as
// docs/agents/ci.md describes.
import { execFileSync, fork } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import process from "node:process";

const path = "/components";
const target = 'section[aria-label="RetainedFoldPanel"]';
const trigger = "button[aria-expanded]";
const probe = { rows: "main > section[aria-label]", rowKey: "aria-label" };

// Playwright serializes this function without module scope.
/* eslint-disable-next-line unicorn/consistent-function-scoping */
function installGalleryProbe({ rows, panel }) {
  const all = () => [...document.querySelectorAll(rows)];
  window.galleryProbe = {
    firstResults: new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector(panel)) {
          return;
        }
        observer.disconnect();
        resolve(window.performanceProbe.afterPaint());
      });
      observer.observe(document, { childList: true, subtree: true });
    }),
    layout() {
      const boxes = all().map((element) => element.getBoundingClientRect());
      const index = all().indexOf(document.querySelector(panel));
      if (index < 0 || index + 1 >= boxes.length) {
        throw new Error("missing-following-row");
      }
      const gaps = boxes.slice(1).map((box, i) => box.top - boxes[i].bottom);
      if (gaps.some((gap) => gap < -1)) {
        throw new Error("overlapping-rows");
      }
      return { index, height: boxes[index].height, gaps };
    },
  };
}

async function start() {
  const { buildCommands } = await import("./e2e/project.ts");
  for (const { executable, args } of buildCommands) {
    execFileSync(executable, args, {
      stdio: "inherit",
      env: { ...process.env, BUILD_COMPONENT_GALLERY: "1" },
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
  const stop = async () => {
    if (app.connected) {
      app.disconnect();
    }
    const timeout = setTimeout(() => app.kill("SIGKILL"), 10000);
    try {
      await exit;
    } finally {
      clearTimeout(timeout);
    }
    const [code, signal] = await exit;
    if (signal || code !== 0) {
      throw new Error(`Benchmark server shutdown failed: ${signal ?? code}`);
    }
  };
  // A timeout or an early exit both mean that the server did not start.
  const ready = await Promise.race([
    once(app, "message", { signal: AbortSignal.timeout(60000) }),
    exit.then(() => null),
  ]).catch(() => null);
  if (ready?.[0] !== "listening") {
    app.kill("SIGKILL");
    await exit;
    throw new Error("Local benchmark server failed to start");
  }
  return { origin: "http://127.0.0.1:" + port, stop };
}

async function journey({ page, origin, phase }) {
  await page.addInitScript(installGalleryProbe, {
    rows: probe.rows,
    panel: target,
  });
  const panel = page.locator(target);
  await phase("open", async () => {
    await page.goto(origin + path, { waitUntil: "domcontentloaded" });
    await panel.waitFor();
    const timings = await page.evaluate(async () => {
      const openMs = await window.galleryProbe.firstResults;
      const navigation = performance.getEntriesByType("navigation")[0];
      return { openMs, renderMs: openMs - navigation.responseEnd };
    });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    return { timings };
  });
  const button = panel.locator(trigger);
  await button.scrollIntoViewIfNeeded();
  const layout = () => page.evaluate(() => window.galleryProbe.layout());
  const before = await layout();
  const { index } = before;
  function check(current, expanded) {
    if (
      current.index !== index ||
      (expanded
        ? current.height <= before.height
        : Math.abs(current.height - before.height) > 1)
    ) {
      throw new Error("incorrect-panel-height");
    }
    if (
      current.gaps.length !== before.gaps.length ||
      current.gaps.some((gap, i) => Math.abs(gap - before.gaps[i]) > 2)
    ) {
      throw new Error("stale-row-spacing");
    }
  }
  for (const expanded of [true, false]) {
    await phase(expanded ? "expand" : "collapse", async () => {
      const elapsedMs = await button.evaluate(async (element, open) => {
        const clicked = performance.now();
        element.click();
        await window.performanceProbe.afterPaint();
        if (element.getAttribute("aria-expanded") !== String(open)) {
          throw new Error("incorrect-panel-state");
        }
        return performance.now() - clicked;
      }, expanded);
      return { timings: { elapsedMs } };
    });
    check(await layout(), expanded);
  }
  await phase("scroll", async () => {
    const elapsedMs = await page.evaluate(async () => {
      const list = document.documentElement;
      const scrolled = performance.now();
      const from = list.scrollTop;
      if (from <= 0) {
        throw new Error("missing-scroll-distance");
      }
      for (let step = 1; step <= 30; step++) {
        list.scrollTop = from * (1 - step / 30);
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      if (list.scrollTop > 1) {
        throw new Error("scroll-failed");
      }
      return (await window.performanceProbe.afterPaint()) - scrolled;
    });
    return { timings: { elapsedMs } };
  });
  await phase("return", () => button.scrollIntoViewIfNeeded());
  check(await layout(), false);
  return { target: index };
}

export default {
  // Change `dataset` when the gallery data changes, and `journeyVersion` when
  // the journey changes. Either change needs `pnpm run benchmark:update`.
  dataset: "component-library-v1",
  journeyVersion: "retained-fold-panel-v1",
  automatic: { local: true, hosted: true },
  threshold: 0.2,
  metrics: [
    "commits",
    "mounts",
    "updates",
    "unmounts",
    "rowMeasurements",
    "measuredRows",
    "rowRemounts",
    "layouts",
    "styleRecalculations",
  ],
  paths: {
    include: [
      "client/",
      "common/",
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "patches/",
      "testing/e2e/project.ts",
      "testing/e2e/start-app.ts",
    ],
    exclude: [
      "*.md",
      "*.test.ts",
      "*.test.tsx",
      "*.spec.ts",
      "*/black-box-tests/*",
      "client/src/features/core/tests/",
      "client/playwright*.config.ts",
    ],
  },
  probe,
  chromium: () =>
    createRequire(new URL("../client/package.json", import.meta.url))(
      "@playwright/test",
    ).chromium,
  start,
  journey,
};
