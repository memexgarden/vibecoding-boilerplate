import type { CDPSession, Locator, Page } from "@playwright/test";

export type ScreenLocator = (
  | { role: Parameters<Page["getByRole"]>[0]; name: string }
  | { label: string }
  | { name: string }
) & { within?: { role: Parameters<Page["getByRole"]>[0]; name: string } };

export type ScreenStep = (
  | { action: "back" }
  | (ScreenLocator & { action: "fill"; value: string })
  | (ScreenLocator & { action: "click" | "focus" | "waitFor" })
  | {
      action: "drag";
      from: ScreenLocator;
      to: ScreenLocator;
      hold?: boolean;
    }
  | {
      action: "pull";
      from: ScreenLocator;
      /** How far the finger moves down, in pixels. */
      distance: number;
      hold?: boolean;
    }
) & { width?: "desktop" | "phone" };

export function screenLocator(page: Page, locator: ScreenLocator): Locator {
  const root = locator.within
    ? page.getByRole(locator.within.role, {
        name: locator.within.name,
        exact: true,
      })
    : page;
  if ("role" in locator) {
    return root.getByRole(locator.role, { name: locator.name, exact: true });
  }
  if ("label" in locator) {
    return root.getByLabel(locator.label, { exact: true });
  }
  return root.getByText(locator.name, { exact: true });
}

// Only the session that started a touch can end it.
const heldTouches = new WeakMap<Page, CDPSession>();

/** Moves one finger down. Playwright has a tap, but no touch that moves. */
async function pullDown(
  page: Page,
  step: Extract<ScreenStep, { action: "pull" }>,
): Promise<void> {
  const box = await screenLocator(page, step.from).boundingBox();
  const viewport = page.viewportSize();
  // A tall source can have its center below the viewport, where a touch misses.
  const top = Math.max(0, box?.y ?? 0);
  const bottom = Math.min(viewport?.height ?? 0, box ? box.y + box.height : 0);
  if (!box || bottom <= top) {
    throw new Error("A pull source is not in the viewport.");
  }
  const x = box.x + box.width / 2;
  const startY = (top + bottom) / 2;
  const session = await page.context().newCDPSession(page);
  heldTouches.set(page, session);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y: startY }],
  });
  for (let move = 1; move <= 10; move++) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: startY + (step.distance * move) / 10 }],
    });
  }
  if (!step.hold) {
    await endTouch(page, "touchEnd");
  }
}

async function endTouch(
  page: Page,
  type: "touchEnd" | "touchCancel",
): Promise<void> {
  const session = heldTouches.get(page);
  if (session) {
    heldTouches.delete(page);
    await session.send("Input.dispatchTouchEvent", { type, touchPoints: [] });
    await session.detach();
  }
}

/** Ends a held drag or pull. A cancelled pull starts no action of the page. */
export async function releaseHeldGesture(page: Page): Promise<void> {
  await page.mouse.up();
  await endTouch(page, "touchCancel");
}

export async function runScreenSteps(
  page: Page,
  steps: readonly ScreenStep[],
  width: "desktop" | "phone",
): Promise<void> {
  for (const step of steps) {
    if (step.width && step.width !== width) {
      continue;
    }
    if (step.action === "back") {
      await page.goBack();
      continue;
    }
    if (step.action === "fill") {
      await screenLocator(page, step).fill(step.value);
      continue;
    }
    if (step.action === "pull") {
      await pullDown(page, step);
      continue;
    }
    if (step.action === "drag") {
      const source = screenLocator(page, step.from);
      const target = screenLocator(page, step.to);
      await source.scrollIntoViewIfNeeded();
      const sourceBox = await source.boundingBox();
      if (!sourceBox) {
        throw new Error("A drag source has no visible box.");
      }
      await page.mouse.move(
        sourceBox.x + sourceBox.width / 2,
        sourceBox.y + sourceBox.height / 2,
      );
      await page.mouse.down();
      // Scroll only after the press, so that a far target cannot move the
      // source out of the viewport before the pointer holds it.
      await target.scrollIntoViewIfNeeded();
      const targetBox = await target.boundingBox();
      if (!targetBox) {
        await page.mouse.up();
        throw new Error("A drag target has no visible box.");
      }
      await page.mouse.move(
        targetBox.x + targetBox.width / 2,
        targetBox.y + targetBox.height / 2,
        { steps: 10 },
      );
      if (!step.hold) {
        await page.mouse.up();
      }
    } else {
      const target = screenLocator(page, step);
      if (step.action === "focus") {
        await target.press("Shift+Tab");
        await page.keyboard.press("Tab");
      } else {
        await target[step.action]();
        if (step.action === "waitFor") {
          await target.scrollIntoViewIfNeeded();
        }
      }
    }
  }
}
