import { describe, expect, it } from "vitest";
import { AuthGlobalPlugin } from "./auth-global-plugin.js";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../core/tests/full-application.js";
import {
  readAttemptCounts,
  readSessionUserIds,
  readUser,
} from "./auth-global-plugin-test-support.js";
import { TEST_OWNER_CREDENTIALS } from "../../core/tests/test-owner.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(params, (app) => new AuthGlobalPlugin(app.frontend));
}

describe("AuthGlobalPlugin sign-in tests", () => {
  it("should afford successful sign-in", async () => {
    const { backend, logic, owner } = await setupTest({ authenticated: false });
    logic.setEmail(TEST_OWNER_CREDENTIALS.email);
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);

    expect(logic.state.signInState).toEqual("pristine");
    expect(logic.state.loadSessionState).toEqual("success");
    expect(logic.state.isSignedIn).toEqual(false);
    expect(logic.state.userId).toEqual(null);
    expect(await readSessionUserIds(backend.db)).toEqual([]);

    const signInP = logic.signIn();
    expect(logic.state.signInState).toEqual("running");
    await signInP;

    expect(logic.state.signInState).toEqual("success");
    expect(logic.state.signInError).toEqual(null);
    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.userId).toEqual(owner.id);
    expect(logic.state.userEmail).toEqual(owner.email);
    expect(logic.state.userName).toEqual(owner.name);
    expect(logic.state.password).toEqual("");
    expect(await readSessionUserIds(backend.db)).toEqual([owner.id]);
  });

  it("should set a message for each field that the backend refuses", async () => {
    const { backend, logic } = await setupTest({ authenticated: false });
    logic.setEmail("not-an-email");

    expect(logic.state.signInState).toEqual("pristine");
    expect(logic.state.signInFieldErrors).toEqual(null);

    const signInP = logic.signIn();
    expect(logic.state.signInState).toEqual("running");
    await signInP;

    expect(logic.state.signInState).toEqual("error");
    expect(logic.state.signInError).toEqual("The request is invalid");
    expect(logic.state.signInFieldErrors).toEqual({
      email: "Enter a valid email address",
      password: "Enter your password",
    });
    expect(logic.state.isSignedIn).toEqual(false);
    expect(await readSessionUserIds(backend.db)).toEqual([]);

    // The next attempt clears the messages.
    logic.setEmail(TEST_OWNER_CREDENTIALS.email);
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.signIn();

    expect(logic.state.signInState).toEqual("success");
    expect(logic.state.signInFieldErrors).toEqual(null);
    expect(logic.state.isSignedIn).toEqual(true);
  });

  it("should set the error state and stay signed out when the password is wrong", async () => {
    const { backend, logic } = await setupTest({ authenticated: false });
    logic.setEmail(TEST_OWNER_CREDENTIALS.email);
    logic.setPassword("wrong-password");

    expect(logic.state.signInState).toEqual("pristine");
    expect(logic.state.isSignedIn).toEqual(false);
    expect(await readSessionUserIds(backend.db)).toEqual([]);

    const signInP = logic.signIn();
    expect(logic.state.signInState).toEqual("running");
    await signInP;

    expect(logic.state.signInState).toEqual("error");
    expect(logic.state.signInError).toEqual("Invalid email or password");
    expect(logic.state.isSignedIn).toEqual(false);
    expect(logic.state.userId).toEqual(null);
    expect(logic.state.password).toEqual("");
    expect(await readSessionUserIds(backend.db)).toEqual([]);
  });

  it("should refuse a fourth sign-in attempt in a short time, even with the correct password", async () => {
    const { backend, logic } = await setupTest({ authenticated: false });
    logic.setEmail(TEST_OWNER_CREDENTIALS.email);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      logic.setPassword("wrong-password");
      await logic.signIn();
      expect(logic.state.signInError).toEqual("Invalid email or password");
    }
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);

    expect(logic.state.isSignedIn).toEqual(false);
    expect(await readAttemptCounts(backend.db, "/sign-in/email")).toEqual([3]);

    const signInP = logic.signIn();
    expect(logic.state.signInState).toEqual("running");
    await signInP;

    expect(logic.state.signInState).toEqual("error");
    expect(logic.state.signInError).toMatch(
      /^Too many sign-in attempts\. Try again in [1-9]\d* seconds?\.$/,
    );
    expect(logic.state.isSignedIn).toEqual(false);
    expect(logic.state.password).toEqual("");
    expect(await readSessionUserIds(backend.db)).toEqual([]);
    expect(await readAttemptCounts(backend.db, "/sign-in/email")).toEqual([3]);
  });

  it("should not admit another account even when its password is correct", async () => {
    const { backend, logic } = await setupTest({ authenticated: false });
    const other = {
      email: "other@example.test",
      name: "Other",
      password: "another-test-password",
    };
    // In single-owner mode no route can create an account, so the trusted
    // setup operation seeds it.
    const otherUser = await backend.services.auth.createAccount(other);
    logic.setEmail(other.email);
    logic.setPassword(other.password);

    expect(logic.state.signInState).toEqual("pristine");
    expect(logic.state.isSignedIn).toEqual(false);

    await logic.signIn();

    expect(logic.state.signInState).toEqual("error");
    expect(logic.state.signInError).toEqual(
      "This account does not have access",
    );
    expect(logic.state.isSignedIn).toEqual(false);
    expect(logic.state.userId).toEqual(null);
    // The SDK accepted the password; the backend refuses every request after it.
    expect(await readSessionUserIds(backend.db)).toEqual([otherUser.id]);
  });

  it("should admit another account in open sign-up mode", async () => {
    const { backend, logic } = await setupTest({
      authenticated: false,
      accountMode: "openSignUp",
    });
    const other = {
      email: "other@example.test",
      name: "Other",
      password: "another-test-password",
    };
    const otherUser = await backend.services.auth.createAccount(other);
    logic.setEmail(other.email);
    logic.setPassword(other.password);

    expect(logic.state.signInState).toEqual("pristine");
    expect(logic.state.isSignedIn).toEqual(false);
    expect(await readSessionUserIds(backend.db)).toEqual([]);

    const signInP = logic.signIn();
    expect(logic.state.signInState).toEqual("running");
    await signInP;

    expect(logic.state.signInState).toEqual("success");
    expect(logic.state.signInError).toEqual(null);
    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.userId).toEqual(otherUser.id);
    expect(logic.state.userName).toEqual(other.name);
    expect(await readSessionUserIds(backend.db)).toEqual([otherUser.id]);
  });

  it("should end the session and accept only the new password after an operator resets it", async () => {
    const { backend, logic, owner } = await setupTest();
    const newPassword = "a-new-test-password";

    expect(logic.state.isSignedIn).toEqual(true);
    expect(await readSessionUserIds(backend.db)).toEqual([owner.id]);

    // The operator command has no route, so the test calls its backend Logic.
    await backend.logic.authPasswordReset.resetPassword({
      password: newPassword,
    });

    expect(await readSessionUserIds(backend.db)).toEqual([]);
    await logic.refresh();
    expect(logic.state.isSignedIn).toEqual(false);

    logic.setEmail(owner.email);
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.signIn();

    expect(logic.state.signInState).toEqual("error");
    expect(logic.state.signInError).toEqual("Invalid email or password");
    expect(logic.state.isSignedIn).toEqual(false);

    logic.setPassword(newPassword);
    await logic.signIn();

    expect(logic.state.signInState).toEqual("success");
    expect(logic.state.isSignedIn).toEqual(true);
    // The account is the same one, so its records are still the user's.
    expect(logic.state.userId).toEqual(owner.id);
    expect(await readUser(backend.db, owner.email)).toEqual(owner);
  });

  it("should change nothing when an operator's password reset is refused", async () => {
    const { backend, logic, owner } = await setupTest();
    const { authPasswordReset } = backend.logic;

    await expect(
      authPasswordReset.resetPassword({ password: "short" }),
    ).rejects.toThrow("Use a password of 8 to 128 characters");
    await expect(
      authPasswordReset.resetPassword({
        email: "other@example.test",
        password: "a-new-test-password",
      }),
    ).rejects.toThrow(
      `In single-owner mode the only account is ${owner.email}. Give no email address`,
    );

    expect(await readSessionUserIds(backend.db)).toEqual([owner.id]);
    await logic.refresh();
    expect(logic.state.isSignedIn).toEqual(true);

    // The password is the one from before.
    await logic.signOut();
    logic.setEmail(owner.email);
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.signIn();

    expect(logic.state.signInState).toEqual("success");
    expect(logic.state.isSignedIn).toEqual(true);
  });

  it("should reset the password of the account with the given email in open sign-up mode", async () => {
    const { backend, logic, owner } = await setupTest({
      authenticated: false,
      accountMode: "openSignUp",
    });
    const { authPasswordReset } = backend.logic;
    const other = {
      email: "other@example.test",
      name: "Other",
      password: "another-test-password",
    };
    const otherUser = await backend.services.auth.createAccount(other);
    const newPassword = "a-new-test-password";

    await expect(
      authPasswordReset.resetPassword({ password: newPassword }),
    ).rejects.toThrow("Give the email address of the account");
    await expect(
      authPasswordReset.resetPassword({
        email: "nobody@example.test",
        password: newPassword,
      }),
    ).rejects.toThrow("No account has the email address nobody@example.test");

    await authPasswordReset.resetPassword({
      email: other.email,
      password: newPassword,
    });

    logic.setEmail(other.email);
    logic.setPassword(other.password);
    await logic.signIn();
    expect(logic.state.signInError).toEqual("Invalid email or password");

    logic.setPassword(newPassword);
    await logic.signIn();
    expect(logic.state.signInState).toEqual("success");
    expect(logic.state.userId).toEqual(otherUser.id);

    // The reset of one account does not change another account.
    await logic.signOut();
    logic.setEmail(owner.email);
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.signIn();
    expect(logic.state.signInState).toEqual("success");
    expect(logic.state.userId).toEqual(owner.id);
  });
});
