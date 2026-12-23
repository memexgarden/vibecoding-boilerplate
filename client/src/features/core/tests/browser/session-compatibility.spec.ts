import { expect } from "@playwright/test";
import { test } from "./browser-test.js";

test("loads the signed-in owner without AbortSignal.any", async ({
  page,
  owner,
}) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(AbortSignal, "any");
  });
  await page.goto("/a-page-that-no-route-has");
  await expect(page.getByText(owner.name, { exact: true })).toBeVisible();
});
