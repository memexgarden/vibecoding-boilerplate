import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import {
  goOffline,
  goOnline,
  resetApp,
  signInAsOwner,
  testOwner,
} from "../fixtures.ts";
import { AppShellPageObject } from "../page-objects/app-shell-page-object.ts";
import { SignInPageObject } from "../page-objects/sign-in-page-object.ts";

const REFUSED_CREDENTIALS = "Invalid email or password";
const NO_CONNECTION =
  "No connection. Check your internet connection and try again.";
// An address from a link, behind the session gate. The app has no page of its
// own at this path, so no feature can remove it, and the page sends no request.
const LINK_ADDRESS = "/an-address-from-a-link?view=all";
const LINK_URL = /\/an-address-from-a-link\?view=all$/;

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
  await expect(appShell.userName(testOwner.name)).toBeHidden();
  await appShell.goto();
  await expect(signInPage.heading).toBeVisible();
});

describe("sign-in", () => {
  test("accepts the email in capital letters", async ({ app, screen }) => {
    const appShell = new AppShellPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);
    await appShell.goto();
    await expect(signInPage.heading).toBeVisible();

    await signInPage.signIn({
      email: testOwner.email.toUpperCase(),
      password: testOwner.password,
    });

    await expect(appShell.userName(testOwner.name)).toBeVisible();
  });

  test("opens the address that the visitor asked for", async ({
    app,
    browser,
    screen,
  }) => {
    const appShell = new AppShellPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);
    await appShell.openAddress(LINK_ADDRESS);
    await expect(signInPage.heading).toBeVisible();

    await signInPage.signIn(testOwner);

    await expect(appShell.userName(testOwner.name)).toBeVisible();
    await expect(browser).toHaveURL(LINK_URL);
  });

  test("refuses a wrong password, keeps the email, and stays signed out", async ({
    app,
    screen,
  }) => {
    const appShell = new AppShellPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);
    await appShell.goto();
    await expect(signInPage.heading).toBeVisible();

    // The password differs only in case, as with Caps Lock on.
    await signInPage.signIn({
      email: testOwner.email,
      password: testOwner.password.toUpperCase(),
    });

    await expect(signInPage.message).toHaveText(REFUSED_CREDENTIALS);
    await expect(signInPage.requestToast).toHaveCount(0);
    await expect(signInPage.emailField).toHaveValue(testOwner.email);
    await appShell.goto();
    await expect(signInPage.heading).toBeVisible();
  });

  test("refuses an email that has no account with the same message", async ({
    app,
    screen,
  }) => {
    const appShell = new AppShellPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);
    const email = "nobody@example.test";
    await appShell.goto();
    await expect(signInPage.heading).toBeVisible();

    await signInPage.signIn({ email, password: testOwner.password });

    await expect(signInPage.message).toHaveText(REFUSED_CREDENTIALS);
    await expect(signInPage.emailField).toHaveValue(email);
    await appShell.goto();
    await expect(signInPage.heading).toBeVisible();
  });

  test("refuses an email address whose domain has no dot", async ({
    app,
    screen,
  }) => {
    const appShell = new AppShellPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);
    // The browser accepts this address in an email field, and the backend
    // does not.
    const email = "owner@example";
    await appShell.goto();
    await expect(signInPage.heading).toBeVisible();

    await signInPage.signIn({ email, password: testOwner.password });

    await expect(
      signInPage.fieldMessage("Enter a valid email address"),
    ).toBeVisible();
    await expect(signInPage.emailField).toHaveValue(email);
    await appShell.goto();
    await expect(signInPage.heading).toBeVisible();
  });

  test("signs in at the third attempt, after two wrong passwords", async ({
    app,
    screen,
  }) => {
    const appShell = new AppShellPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);
    await appShell.goto();
    await expect(signInPage.heading).toBeVisible();
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      await signInPage.signIn({
        email: testOwner.email,
        password: "wrong-password",
      });
      // The fields stay disabled while an attempt runs, and `fill()` waits
      // until they are enabled. So the next attempt does not start while this
      // one runs.
      await expect(signInPage.message).toHaveText(REFUSED_CREDENTIALS);
    }

    await signInPage.signIn(testOwner);

    await expect(appShell.userName(testOwner.name)).toBeVisible();
  });

  test("refuses a fourth attempt in a short time, even with the correct password", async ({
    app,
    screen,
  }) => {
    const appShell = new AppShellPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);
    await appShell.goto();
    await expect(signInPage.heading).toBeVisible();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await signInPage.signIn({
        email: testOwner.email,
        password: "wrong-password",
      });
      await expect(signInPage.message).toHaveText(REFUSED_CREDENTIALS);
    }

    await signInPage.signIn(testOwner);

    await expect(signInPage.message).toHaveText(
      /^Too many sign-in attempts\. Try again in [1-9]\d* seconds?\.$/,
    );
    await expect(signInPage.emailField).toHaveValue(testOwner.email);
    await appShell.goto();
    await expect(signInPage.heading).toBeVisible();
  });

  test("stays on the sign-in page without a connection, and signs in when it returns", async ({
    app,
    browser,
    screen,
  }) => {
    const appShell = new AppShellPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);
    await appShell.goto();
    await expect(signInPage.heading).toBeVisible();
    await goOffline(browser);

    await signInPage.signIn(testOwner);

    await expect(signInPage.message).toHaveText(NO_CONNECTION);
    await expect(signInPage.emailField).toHaveValue(testOwner.email);
    await expect(signInPage.heading).toBeVisible();

    await goOnline(browser);
    await signInPage.signIn(testOwner);

    await expect(appShell.userName(testOwner.name)).toBeVisible();
  });
});

describe("a signed-in user", () => {
  beforeEach(async ({ app, browser }) => {
    await signInAsOwner(app, browser);
  });

  test("opens the start page after sign-out and another sign-in", async ({
    app,
    browser,
    screen,
  }) => {
    const appShell = new AppShellPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);
    await appShell.openAddress(LINK_ADDRESS);
    await expect(appShell.userName(testOwner.name)).toBeVisible();
    await expect(browser).toHaveURL(LINK_URL);

    await appShell.signOut();
    await expect(signInPage.heading).toBeVisible();
    await signInPage.signIn(testOwner);

    await expect(appShell.userName(testOwner.name)).toBeVisible();
    await expect(browser).not.toHaveURL(LINK_URL);
  });

  test("goes to the start page from the sign-in page", async ({
    app,
    screen,
  }) => {
    const appShell = new AppShellPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);

    await signInPage.goto();

    await expect(appShell.userName(testOwner.name)).toBeVisible();
    await expect(signInPage.heading).toBeHidden();
  });

  test("stays signed in when sign-out has no connection, and signs out when it returns", async ({
    app,
    browser,
    screen,
  }) => {
    const appShell = new AppShellPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);
    await appShell.openAddress(LINK_ADDRESS);
    await expect(appShell.userName(testOwner.name)).toBeVisible();
    await goOffline(browser);

    await appShell.signOut();

    await expect(appShell.signOutMessage).toHaveText(NO_CONNECTION);
    await expect(appShell.userName(testOwner.name)).toBeVisible();

    await goOnline(browser);
    await appShell.signOut();

    await expect(signInPage.heading).toBeVisible();
    await appShell.goto();
    await expect(signInPage.heading).toBeVisible();
  });
});
