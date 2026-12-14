import { expect } from "@playwright/test";
import { test } from "./browser-test.js";
import { ComponentLibraryPageObject } from "./component-library-page-object.js";

test.use({ authenticated: false });

const PHONE = { width: 390, height: 844 };
const PHONE_TURNED = { width: 844, height: 390 };

test.describe("on a phone", () => {
  test.use({ hasTouch: true, viewport: PHONE });

  test("opens as a bottom sheet, and a swipe down closes it", async ({
    page,
  }) => {
    const gallery = new ComponentLibraryPageObject(page);
    await gallery.goto();
    await gallery.profileTrigger.click();
    await expect(gallery.sheetHandle(gallery.profileDialog)).toBeVisible();
    await expect
      .poll(async () => {
        const box = await gallery.profileDialog.boundingBox();
        return box && [box.x, box.width, box.y + box.height];
      })
      .toEqual([0, PHONE.width, PHONE.height]);
    await expect(gallery.profileCloseIcon).toHaveCount(0);

    await gallery.swipeDown(gallery.profileDialog);

    await expect(gallery.profileDialog).toBeHidden();
  });

  test("keeps the sheet, its text, and the focus when the phone turns", async ({
    page,
  }) => {
    const gallery = new ComponentLibraryPageObject(page);
    await gallery.goto();
    await gallery.profileTrigger.click();
    await gallery.displayName.fill("Grace Hopper");

    await page.setViewportSize(PHONE_TURNED);

    await expect(gallery.displayName).toHaveValue("Grace Hopper");
    await expect(gallery.displayName).toBeFocused();
    await expect(gallery.sheetHandle(gallery.profileDialog)).toBeVisible();
    await expect(gallery.saveProfile).toBeInViewport({ ratio: 1 });

    await gallery.saveProfile.click();
    await expect(gallery.profileDialog).toBeHidden();
    await gallery.profileTrigger.click();
    await expect(gallery.profileDialog).toBeVisible();
    await expect(gallery.sheetHandle(gallery.profileDialog)).toHaveCount(0);
  });

  test("stacks a second sheet, also after the phone turned", async ({
    page,
  }) => {
    const gallery = new ComponentLibraryPageObject(page);
    await gallery.goto();
    await gallery.profileTrigger.click();
    await page.setViewportSize(PHONE_TURNED);

    await gallery.usernameRulesTrigger.click();

    await expect(gallery.sheetHandle(gallery.usernameRules)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(gallery.usernameRules).toBeHidden();
    await expect(gallery.profileDialog).toBeVisible();
  });
});

test("opens as a centred dialog on a wide screen, and keeps its text in a narrow window", async ({
  page,
}) => {
  const gallery = new ComponentLibraryPageObject(page);
  await gallery.goto();
  await gallery.profileTrigger.click();
  await expect(gallery.sheetHandle(gallery.profileDialog)).toHaveCount(0);
  await expect(gallery.profileCloseIcon).toBeVisible();
  await gallery.displayName.fill("Grace Hopper");

  await page.setViewportSize(PHONE);

  await expect(gallery.displayName).toHaveValue("Grace Hopper");
  await gallery.usernameRulesTrigger.click();
  await expect(gallery.usernameRules).toBeVisible();
  await expect(gallery.sheetHandle(gallery.usernameRules)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(gallery.usernameRules).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(gallery.profileDialog).toBeHidden();
  await expect(gallery.profileTrigger).toBeFocused();
});
