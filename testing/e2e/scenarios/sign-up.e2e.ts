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
import {
  SignUpPageObject,
  type SignUpFields,
} from "../page-objects/sign-up-page-object.ts";

const VISITOR: SignUpFields = {
  name: "New User",
  email: "new-user@example.test",
  password: "a-test-password-for-sign-up",
};

/** The values at the edges of the groups of values that the form accepts. */
const ACCEPTED_INPUTS: { input: string; fields: Partial<SignUpFields> }[] = [
  { input: "a name of 1 character", fields: { name: "N" } },
  { input: "a name of 200 characters", fields: { name: "n".repeat(200) } },
  { input: "a password of 8 characters", fields: { password: "8-chars!" } },
  {
    input: "a password of 128 characters",
    fields: { password: "p".repeat(128) },
  },
];

/** A value from each group of values that the form refuses, at its edge. */
const REFUSED_INPUTS: {
  input: string;
  fields: Partial<SignUpFields>;
  message: string;
}[] = [
  {
    input: "a name of only spaces",
    fields: { name: "   " },
    message: "Enter your name",
  },
  {
    input: "a name of 201 characters",
    fields: { name: "n".repeat(201) },
    message: "Use 200 characters or fewer",
  },
  {
    // The browser does not send an address without "@". This address passes
    // the check of the browser, and the backend refuses it.
    input: "an email address with no dot in its domain",
    fields: { email: "new-user@example" },
    message: "Enter a valid email address",
  },
  {
    input: "a password of 7 characters",
    fields: { password: "7-chars" },
    message: "Use at least 8 characters",
  },
  {
    input: "a password of 129 characters",
    fields: { password: "p".repeat(129) },
    message: "Use 128 characters or fewer",
  },
];

/**
 * After a refusal, the visitor corrects only the wrong value. The E2E engine
 * does not read the value of a password field, so the test after a lost
 * connection shows that the form keeps the password.
 */
async function expectFieldsToHold(
  signUpPage: SignUpPageObject,
  fields: SignUpFields,
): Promise<void> {
  await expect(signUpPage.nameField).toHaveValue(fields.name);
  await expect(signUpPage.emailField).toHaveValue(fields.email);
}

describe("in open sign-up mode", () => {
  beforeEach(async ({ app, browser }) => {
    await resetApp(app, browser, { accountMode: "openSignUp" });
  });

  test("makes an account, and signs the new user in", async ({
    app,
    browser,
    screen,
  }) => {
    const signUpPage = new SignUpPageObject(app, screen);
    const appShell = new AppShellPageObject(app, screen);

    await signUpPage.goto();
    await signUpPage.signUp(VISITOR);

    await expect(appShell.userName(VISITOR.name)).toBeVisible();

    // After a reload, the page has only what the browser and the backend kept.
    await browser.reload();

    await expect(appShell.userName(VISITOR.name)).toBeVisible();
  });

  test("keeps the account, so that the new user can sign in after sign-out", async ({
    app,
    screen,
  }) => {
    const signUpPage = new SignUpPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);
    const appShell = new AppShellPageObject(app, screen);
    await signUpPage.goto();
    await signUpPage.signUp(VISITOR);
    await expect(appShell.userName(VISITOR.name)).toBeVisible();

    await appShell.signOut();
    await signInPage.signIn(VISITOR);

    await expect(appShell.userName(VISITOR.name)).toBeVisible();
  });

  test("leads a visitor from the sign-in page to the sign-up page, and back", async ({
    app,
    screen,
  }) => {
    const signInPage = new SignInPageObject(app, screen);
    const signUpPage = new SignUpPageObject(app, screen);

    await signInPage.goto();
    await signInPage.openSignUp();

    await expect(signUpPage.heading).toBeVisible();

    await signUpPage.openSignIn();

    await expect(signInPage.heading).toBeVisible();
  });

  for (const { input, fields } of ACCEPTED_INPUTS) {
    test(`accepts ${input}`, async ({ app, screen }) => {
      const signUpPage = new SignUpPageObject(app, screen);
      const appShell = new AppShellPageObject(app, screen);
      const visitor = { ...VISITOR, ...fields };

      await signUpPage.goto();
      await signUpPage.signUp(visitor);

      await expect(appShell.userName(visitor.name)).toBeVisible();
    });
  }

  for (const { input, fields, message } of REFUSED_INPUTS) {
    test(`refuses ${input}, and keeps the fields`, async ({
      app,
      browser,
      screen,
    }) => {
      const signUpPage = new SignUpPageObject(app, screen);
      const appShell = new AppShellPageObject(app, screen);
      const attempt = { ...VISITOR, ...fields };

      await signUpPage.goto();
      await signUpPage.signUp(attempt);

      await expect(signUpPage.fieldMessage(message)).toHaveCount(1);
      await expect(signUpPage.fieldMessage(message)).toBeVisible();
      await expectFieldsToHold(signUpPage, attempt);

      // A signed-in user does not see the form, and an address that has an
      // account cannot get another one. So when the form shows after a reload,
      // and the sign-up works, the refused attempt started no session and made
      // no account with the address of the visitor.
      await browser.reload();
      await signUpPage.signUp(VISITOR);

      await expect(appShell.userName(VISITOR.name)).toBeVisible();
    });
  }

  test("refuses an email address that has an account, and keeps that account as it was", async ({
    app,
    screen,
  }) => {
    const signUpPage = new SignUpPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);
    const appShell = new AppShellPageObject(app, screen);
    const attempt = { ...VISITOR, email: testOwner.email };

    await signUpPage.goto();
    await signUpPage.signUp(attempt);

    await expect(
      signUpPage.fieldMessage(
        "An account with this email address exists already",
      ),
    ).toBeVisible();
    await expectFieldsToHold(signUpPage, attempt);

    // The owner's password still works, and the account has the owner's name,
    // not the name of the attempt.
    await signInPage.goto();
    await signInPage.signIn(testOwner);

    await expect(appShell.userName(testOwner.name)).toBeVisible();
  });

  test("keeps the fields when the connection fails, and makes the account on the next attempt", async ({
    app,
    browser,
    screen,
  }) => {
    const signUpPage = new SignUpPageObject(app, screen);
    const appShell = new AppShellPageObject(app, screen);
    await signUpPage.goto();
    // The form shows only after the page has asked the backend if sign-up is
    // open. Without this wait, that request can fail too.
    await expect(signUpPage.heading).toBeVisible();

    await goOffline(browser);
    await signUpPage.signUp(VISITOR);

    await expect(signUpPage.messages).toHaveText([
      "No connection. Check your internet connection and try again.",
    ]);
    await expectFieldsToHold(signUpPage, VISITOR);

    // The visitor sends the form again without a new password, so the form
    // kept the password.
    await goOnline(browser);
    await signUpPage.createAccount();

    await expect(appShell.userName(VISITOR.name)).toBeVisible();
  });
});

describe("in single-owner mode", () => {
  beforeEach(async ({ app, browser }) => {
    await resetApp(app, browser, { accountMode: "singleOwner" });
  });

  test("tells a visitor that sign-up is closed, and leads to the sign-in page", async ({
    app,
    screen,
  }) => {
    const signUpPage = new SignUpPageObject(app, screen);
    const signInPage = new SignInPageObject(app, screen);

    await signUpPage.goto();

    await expect(signUpPage.closedHeading).toBeVisible();
    await expect(signUpPage.nameField).toBeHidden();

    await signUpPage.openSignIn();

    await expect(signInPage.heading).toBeVisible();
    // The sign-in page uses the answer that the sign-up page loaded. So the
    // link is absent because sign-up is closed, not because the page still
    // waits for the answer.
    await expect(signInPage.signUpLink).toBeHidden();
  });
});

// The rule does not depend on the account mode, so the test runs in the mode
// of the project.
describe("a signed-in user", () => {
  beforeEach(async ({ app, browser }) => {
    await resetApp(app, browser);
    await signInAsOwner(app, browser);
  });

  test("sees the app, and not the form", async ({ app, screen }) => {
    const signUpPage = new SignUpPageObject(app, screen);
    const appShell = new AppShellPageObject(app, screen);

    await signUpPage.goto();

    await expect(appShell.userName(testOwner.name)).toBeVisible();
  });
});
