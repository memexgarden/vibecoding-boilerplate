import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { ScreenStep } from "./screen-steps.js";
import { captureScreens, type Screen } from "./screens.js";

const REQUEST_FILE = path.resolve(".browser-test/screens/request.json");
const DRAG_PAGE = `<!doctype html>
<main style="min-height:2000px">
  <h1>Ready</h1>
  <button aria-label="Move note" style="touch-action:none">Note</button>
  <section aria-label="Drop target" style="margin-top:80px;height:100px">Drop here</section>
</main>
<script>
  const heading = document.querySelector('h1');
  const source = document.querySelector('button');
  const target = document.querySelector('section');
  let held = false;
  let moves = 0;
  source.addEventListener('pointerdown', () => { held = true; moves = 0; });
  document.addEventListener('pointermove', (event) => {
    if (!held || event.buttons !== 1) return;
    moves += 1;
    const box = target.getBoundingClientRect();
    if (moves > 1 && event.clientY >= box.top) heading.textContent = 'Dragging';
  });
  document.addEventListener('pointerup', () => {
    if (held) heading.textContent = 'Dropped';
    held = false;
  });
  window.addEventListener('resize', () => {
    if (held) {
      heading.textContent = 'Cancelled';
      held = false;
    }
  });
</script>`;
const PULL_PAGE = `<!doctype html>
<main aria-label="Page" style="min-height:2000px">
  <h1>Ready</h1>
</main>
<script>
  const heading = document.querySelector('h1');
  let startY = 0;
  document.addEventListener('touchstart', (event) => {
    startY = event.touches[0].clientY;
  });
  document.addEventListener('touchmove', (event) => {
    event.preventDefault();
    if (startY < innerHeight && event.touches[0].clientY - startY >= 150) heading.textContent = 'Pulled';
  }, { passive: false });
  document.addEventListener('touchend', () => {
    if (heading.textContent === 'Pulled') heading.textContent = 'Refreshed';
  });
  document.addEventListener('touchcancel', () => { heading.textContent = 'Cancelled'; });
</script>`;

function gestureCase(gesture: "drag" | "pull", hold: boolean) {
  if (gesture === "pull") {
    return {
      body: PULL_PAGE,
      step: {
        action: "pull",
        // Its center is below both viewports.
        from: { role: "main", name: "Page" },
        distance: 150,
        hold,
      } satisfies ScreenStep,
      captured: hold ? "Pulled" : "Refreshed",
      after: hold ? "Cancelled" : "Refreshed",
    };
  }
  return {
    body: DRAG_PAGE,
    step: {
      action: "drag",
      from: hold
        ? { role: "button", name: "Move note" }
        : { label: "Move note" },
      to: hold
        ? { role: "region", name: "Drop target" }
        : { name: "Drop here" },
      hold,
    } satisfies ScreenStep,
    captured: hold ? "Dragging" : "Dropped",
    after: "Dropped",
  };
}

for (const { gesture, hold } of [
  { gesture: "drag", hold: true },
  { gesture: "drag", hold: false },
  { gesture: "pull", hold: true },
  { gesture: "pull", hold: false },
] as const) {
  test(`captures ${gesture} states with hold=${hold}`, async ({ page }) => {
    const { body, step, captured, after } = gestureCase(gesture, hold);
    const outputDirectory = await mkdtemp(
      path.join(os.tmpdir(), "screen-gesture-"),
    );
    const original = await readFile(REQUEST_FILE, "utf8").catch(() => null);
    await mkdir(path.dirname(REQUEST_FILE), { recursive: true });
    await writeFile(
      REQUEST_FILE,
      JSON.stringify({ outputDirectory, routes: [] }),
    );
    await page.route("**/gesture-fixture", (route) =>
      route.fulfill({ contentType: "text/html", body }),
    );
    try {
      const screens: Screen[] = [
        {
          route: "/gesture-fixture",
          url: "/gesture-fixture",
          steps: [step],
        },
      ];
      await captureScreens(page, screens);
      const capture = JSON.parse(
        await readFile(
          path.join(outputDirectory, "gesture-fixture.json"),
          "utf8",
        ),
      ) as {
        results: {
          file: string;
          measurements: {
            headings: { text: string }[];
            viewport: { height: number };
            document: { height: number };
          };
        }[];
      };
      expect(capture.results).toHaveLength(4);
      for (const result of capture.results) {
        expect(result.measurements.headings[0]?.text).toBe(captured);
        const png = await readFile(path.join(outputDirectory, result.file));
        expect(png.subarray(1, 4).toString()).toBe("PNG");
        expect(png.readUInt32BE(20)).toBe(
          hold
            ? result.measurements.viewport.height
            : result.measurements.document.height,
        );
      }
      await expect(page.getByRole("heading")).toHaveText(after);
      page.screenshot = async () => {
        throw new Error("Capture failed");
      };
      await expect(captureScreens(page, screens)).rejects.toThrow(
        "Capture failed",
      );
      await expect(page.getByRole("heading")).toHaveText(after);
    } finally {
      if (original === null) {
        await rm(REQUEST_FILE, { force: true });
      } else {
        await writeFile(REQUEST_FILE, original);
      }
      await rm(outputDirectory, { recursive: true, force: true });
    }
  });
}

test.describe("at the device scale of ui:screens", () => {
  test.use({ deviceScaleFactor: 0.75 });

  test("takes an element at 0.75, or at 1 when the screen asks", async ({
    page,
  }) => {
    const outputDirectory = await mkdtemp(
      path.join(os.tmpdir(), "screen-element-"),
    );
    const original = await readFile(REQUEST_FILE, "utf8").catch(() => null);
    await mkdir(path.dirname(REQUEST_FILE), { recursive: true });
    await writeFile(
      REQUEST_FILE,
      JSON.stringify({ outputDirectory, routes: [] }),
    );
    await page.route("**/element-fixture", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><main><h1>Ready</h1><section aria-label="Card" style="position:absolute;top:120px;left:20px;width:400px;height:100px;padding:12px">Card</section></main>`,
      }),
    );
    try {
      const element = { role: "region", name: "Card" } as const;
      await captureScreens(page, [
        { route: "/element-fixture", url: "/element-fixture", element },
        {
          route: "/element-fixture",
          url: "/element-fixture",
          state: "full-scale",
          element,
          scale: 1,
          desktopOnly: "The fixture has one layout.",
        },
      ]);
      const read = async (file: string) =>
        JSON.parse(
          await readFile(path.join(outputDirectory, file), "utf8"),
        ) as {
          results: {
            width: string;
            scale: number;
            image: { width: number; height: number };
            element: { width: number; height: number; padding: string };
          }[];
        };
      const scaled = await read("element-fixture.json");
      expect(scaled.results).toHaveLength(4);
      for (const result of scaled.results) {
        expect(result.scale).toBe(0.75);
        expect(result.element.padding).toBe("12px");
        expect(result.image.width).toBe(
          Math.round(result.element.width * 0.75),
        );
      }
      const full = await read("element-fixture--full-scale.json");
      expect(full.results.map((result) => result.width)).toEqual([
        "desktop",
        "desktop",
      ]);
      for (const result of full.results) {
        expect(result.scale).toBe(1);
        expect(result.image).toEqual({
          width: result.element.width,
          height: result.element.height,
        });
      }
    } finally {
      if (original === null) {
        await rm(REQUEST_FILE, { force: true });
      } else {
        await writeFile(REQUEST_FILE, original);
      }
      await rm(outputDirectory, { recursive: true, force: true });
    }
  });
});
