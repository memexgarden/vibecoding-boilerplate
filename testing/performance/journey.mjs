/* global window, document, requestAnimationFrame */
import { once } from "node:events";
import { installProbe } from "./probe.mjs";
import { scenario } from "../performance.project.mjs";

export async function journey(browser, origin, width) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    serviceWorkers: "block",
  });
  try {
    // External assets and APIs would make runs depend on the network.
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (
        url.origin !== new URL(origin).origin ||
        (route.request().method() !== "GET" &&
          !url.pathname.startsWith("/api/"))
      ) {
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.name));

    await page.addInitScript(installProbe, scenario);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    const events = [];
    const windows = {};
    cdp.on("Tracing.dataCollected", ({ value }) => {
      for (const { name, ts } of value) {
        if (name === "DrawFrame" || name === "Paint") {
          events.push({ name, ts });
        }
      }
    });
    await cdp.send("Tracing.start", {
      categories:
        "devtools.timeline,disabled-by-default-devtools.timeline.frame",
      transferMode: "ReportEvents",
    });
    const counters = async () =>
      Object.fromEntries(
        (await cdp.send("Performance.getMetrics")).metrics.map((m) => [
          m.name,
          m.value,
        ]),
      );
    let base = await counters();
    const samples = {};
    const begin = async () => {
      base = await counters();
      await page.evaluate(() => window.renderProbe.reset());
    };
    const finish = async (name, extra = {}) => {
      // Fixed observation tail includes follow-up commits and effects.
      await page.waitForTimeout(250);
      const stats = await page.evaluate(() => window.renderProbe.read());
      const end = await counters();
      windows[name] = [base.Timestamp * 1e6, end.Timestamp * 1e6];
      samples[name] = {
        ...extra,
        ...stats,
        layouts: end.LayoutCount - base.LayoutCount,
        styleRecalculations: end.RecalcStyleCount - base.RecalcStyleCount,
      };
    };
    await page.goto(origin + scenario.path, { waitUntil: "domcontentloaded" });
    const panel = page.locator(scenario.target);
    await panel.waitFor();
    const startup = await page.evaluate(async () => {
      const openMs = await window.renderProbe.firstResults;
      const navigation = performance.getEntriesByType("navigation")[0];
      return { openMs, renderMs: openMs - navigation.responseEnd };
    });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await finish("open", startup);
    const button = panel.locator(scenario.trigger);
    await button.scrollIntoViewIfNeeded();
    const layout = () => page.evaluate(() => window.renderProbe.layout());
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
      await begin();
      const elapsedMs = await button.evaluate(async (element, open) => {
        const start = performance.now();
        element.click();
        await window.renderProbe.afterPaint();
        if (element.getAttribute("aria-expanded") !== String(open)) {
          throw new Error("incorrect-panel-state");
        }
        return performance.now() - start;
      }, expanded);
      await finish(expanded ? "expand" : "collapse", { elapsedMs });
      check(await layout(), expanded);
    }
    await begin();
    const elapsedMs = await page.evaluate(async () => {
      const probe = window.renderProbe;
      const list = probe.scroller();
      const start = performance.now();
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
      return (await probe.afterPaint()) - start;
    });
    await finish("scroll", { elapsedMs });
    await begin();
    await button.scrollIntoViewIfNeeded();
    await finish("return");
    check(await layout(), false);
    if (errors.length) {
      throw new Error("benchmark-page-error-" + errors[0]);
    }
    const complete = once(cdp, "Tracing.tracingComplete", {
      signal: AbortSignal.timeout(10000),
    });
    await cdp.send("Tracing.end");
    const [trace] = await complete;
    if (trace.dataLossOccurred) {
      throw new Error("incomplete-frame-trace");
    }
    for (const [name, [start, end]] of Object.entries(windows)) {
      const during = events.filter(
        (event) => event.ts >= start && event.ts <= end,
      );
      samples[name].drawnFrames = during.filter(
        (event) => event.name === "DrawFrame",
      ).length;
      samples[name].paints = during.filter(
        (event) => event.name === "Paint",
      ).length;
    }
    return { index, samples };
  } finally {
    await context.close();
  }
}
