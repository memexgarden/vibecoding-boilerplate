import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetApp, signInAsOwner, testOwner } from "../fixtures.ts";
import { AppShellPageObject } from "../page-objects/app-shell-page-object.ts";
import { SignInPageObject } from "../page-objects/sign-in-page-object.ts";

beforeEach(async ({ app, browser }) => {
  await resetApp(app, browser);
});

test("sign-in persists after reload", async ({ app, browser, screen }) => {
  const appShell = new AppShellPageObject(app, screen);
  const signInPage = new SignInPageObject(app, screen);

  await appShell.goto();
  await signInPage.signIn(testOwner);

  await expect(appShell.userName(testOwner.name)).toBeVisible();
  await browser.reload();
  await expect(appShell.banner).toContainText(testOwner.name);
});

test("signed-in owner can sign out", async ({ app, browser, screen }) => {
  const appShell = new AppShellPageObject(app, screen);
  const signInPage = new SignInPageObject(app, screen);

  await signInAsOwner(app, browser);
  await appShell.goto();
  await expect(appShell.userName(testOwner.name)).toBeVisible();

  await appShell.signOut();
  await expect(signInPage.heading).toBeVisible();
});
