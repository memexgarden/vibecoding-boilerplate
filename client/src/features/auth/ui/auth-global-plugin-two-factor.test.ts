import { describe, expect, it, onTestFinished, vi } from "vitest";
import { AuthGlobalPlugin } from "./auth-global-plugin.js";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../core/tests/full-application.js";
import { TEST_OWNER_CREDENTIALS } from "../../core/tests/test-owner.js";
import {
  countTrustedBrowsers,
  readSessionUserIds,
  turnOnTwoFactor,
} from "./auth-global-plugin-test-support.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(
    { backendOptions: { twoFactor: "optional" }, ...params },
    (app) => new AuthGlobalPlugin(app.frontend),
  );
}

/** The owner has an authenticator app, and is signed out at the password step. */
async function setupSignedOutWithTwoFactor() {
  const app = await setupTest();
  const seeded = await turnOnTwoFactor(app);
  await app.logic.signOut();
  app.logic.setEmail(TEST_OWNER_CREDENTIALS.email);
  app.logic.setPassword(TEST_OWNER_CREDENTIALS.password);
  return { ...app, ...seeded };
}

// The SDK allows 3 sign-in and 3 code requests in 10 seconds for one caller.
// A test with a fake clock moves past each window, so it needs no wait.
function nextWindow() {
  vi.setSystemTime(Date.now() + 11_000);
}

describe("AuthGlobalPlugin two-factor sign-in tests", () => {
  it("should ask for a code after the password and start no session", async () => {
    const { backend, logic } = await setupSignedOutWithTwoFactor();

    expect(logic.state.signInStep).toEqual("password");
    expect(await readSessionUserIds(backend.db)).toEqual([]);

    const signInP = logic.signIn();
    expect(logic.state.signInState).toEqual("running");
    await signInP;

    expect(logic.state.signInState).toEqual("success");
    expect(logic.state.signInStep).toEqual("secondFactor");
    expect(logic.state.secondFactorMethod).toEqual("totp");
    expect(logic.state.isSignedIn).toEqual(false);
    expect(logic.state.password).toEqual("");
    expect(await readSessionUserIds(backend.db)).toEqual([]);
  });

  it("should sign in with the code from the app", async () => {
    const { backend, logic, owner, setupKey } =
      await setupSignedOutWithTwoFactor();
    await logic.signIn();
    logic.setSecondFactorCode(backend.authenticator.totpCode(setupKey));

    const verifyP = logic.verifySecondFactor();
    expect(logic.state.verifySecondFactorState).toEqual("running");
    expect(await readSessionUserIds(backend.db)).toEqual([]);
    await verifyP;

    expect(logic.state.verifySecondFactorState).toEqual("success");
    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.userId).toEqual(owner.id);
    expect(logic.state.twoFactorEnabled).toEqual(true);
    expect(logic.state.signInStep).toEqual("password");
    expect(logic.state.secondFactorCode).toEqual("");
    expect(await readSessionUserIds(backend.db)).toEqual([owner.id]);
    expect(await countTrustedBrowsers(backend.db, owner.id)).toEqual(0);
  });

  it("should refuse a wrong code at its field and keep the second step", async () => {
    const { backend, logic, owner, setupKey } =
      await setupSignedOutWithTwoFactor();
    await logic.signIn();
    logic.setSecondFactorCode(backend.authenticator.wrongTotpCode(setupKey));

    await logic.verifySecondFactor();

    expect(logic.state.verifySecondFactorState).toEqual("error");
    expect(logic.state.verifySecondFactorFieldErrors).toEqual({
      code: "The code is not correct",
    });
    expect(logic.state.signInStep).toEqual("secondFactor");
    expect(logic.state.isSignedIn).toEqual(false);
    expect(await readSessionUserIds(backend.db)).toEqual([]);

    // The same second step accepts the correct code.
    logic.setSecondFactorCode(backend.authenticator.totpCode(setupKey));
    await logic.verifySecondFactor();

    expect(logic.state.verifySecondFactorState).toEqual("success");
    expect(logic.state.verifySecondFactorFieldErrors).toEqual(null);
    expect(logic.state.isSignedIn).toEqual(true);
    expect(await readSessionUserIds(backend.db)).toEqual([owner.id]);
  });

  it("should lock the account after ten wrong codes and refuse the correct code", async () => {
    const { backend, logic, owner, setupKey } =
      await setupSignedOutWithTwoFactor();
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    onTestFinished(() => void vi.useRealTimers());

    // A second step takes 5 wrong codes, so the 10 wrong codes of the lock
    // need two sign-ins.
    for (let step = 0; step < 2; step++) {
      nextWindow();
      // The first step empties the password field.
      logic.setPassword(TEST_OWNER_CREDENTIALS.password);
      await logic.signIn();
      for (let attempt = 0; attempt < 5; attempt++) {
        nextWindow();
        logic.setSecondFactorCode(
          backend.authenticator.wrongTotpCode(setupKey),
        );
        await logic.verifySecondFactor();
        expect(logic.state.verifySecondFactorFieldErrors).toEqual({
          code: "The code is not correct",
        });
      }
    }
    nextWindow();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.signIn();
    nextWindow();
    logic.setSecondFactorCode(backend.authenticator.totpCode(setupKey));

    await logic.verifySecondFactor();

    expect(logic.state.verifySecondFactorState).toEqual("error");
    expect(logic.state.verifySecondFactorError).toEqual(
      "Too many wrong codes. The account accepts no code for up to 15 minutes.",
    );
    expect(logic.state.isSignedIn).toEqual(false);
    expect(await readSessionUserIds(backend.db)).toEqual([]);
    const lock = await backend.db
      .selectFrom("twoFactor")
      .select("lockedUntil")
      .where("userId", "=", owner.id)
      .executeTakeFirstOrThrow();
    expect(lock.lockedUntil).not.toEqual(null);
  });

  it("should not sign out while the confirmation of a setup runs", async () => {
    const { backend, logic, owner, transport } = await setupTest();
    const { totpUri } = await logic.reader.startTwoFactorSetup(
      TEST_OWNER_CREDENTIALS.password,
    );
    const setupKey = new URL(totpUri).searchParams.get("secret") ?? "";
    const held = transport.holdNextResponse();

    const confirmP = logic.reader.confirmTwoFactorSetup(
      backend.authenticator.totpCode(setupKey),
    );
    await held.reached;
    await logic.signOut();

    expect(logic.state.signOutState).toEqual("pristine");
    held.release();
    await confirmP;

    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.twoFactorEnabled).toEqual(true);
    expect(await readSessionUserIds(backend.db)).toEqual([owner.id]);
  });

  it("should sign in once with each backup code", async () => {
    const { backend, logic, owner, backupCodes } =
      await setupSignedOutWithTwoFactor();
    const [code = ""] = backupCodes;
    await logic.signIn();
    logic.setSecondFactorMethod("backupCode");
    logic.setSecondFactorCode(code);

    await logic.verifySecondFactor();

    expect(logic.state.verifySecondFactorState).toEqual("success");
    expect(logic.state.isSignedIn).toEqual(true);
    expect(await readSessionUserIds(backend.db)).toEqual([owner.id]);

    await logic.signOut();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.signIn();
    logic.setSecondFactorMethod("backupCode");
    logic.setSecondFactorCode(code);
    await logic.verifySecondFactor();

    expect(logic.state.verifySecondFactorState).toEqual("error");
    expect(logic.state.verifySecondFactorFieldErrors).toEqual({
      code: "The code is not correct",
    });
    expect(logic.state.isSignedIn).toEqual(false);
    expect(await readSessionUserIds(backend.db)).toEqual([]);
  });

  it("should ask a trusted browser for no code at the next sign-in", async () => {
    const { backend, logic, owner, setupKey } =
      await setupSignedOutWithTwoFactor();
    await logic.signIn();
    logic.setTrustDevice(true);
    logic.setSecondFactorCode(backend.authenticator.totpCode(setupKey));
    await logic.verifySecondFactor();

    expect(logic.state.isSignedIn).toEqual(true);
    expect(await countTrustedBrowsers(backend.db, owner.id)).toEqual(1);

    await logic.signOut();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.signIn();

    expect(logic.state.signInState).toEqual("success");
    expect(logic.state.signInStep).toEqual("password");
    expect(logic.state.isSignedIn).toEqual(true);
    expect(await readSessionUserIds(backend.db)).toEqual([owner.id]);
    // Each sign-in replaces the record, so a stolen old cookie stops working.
    expect(await countTrustedBrowsers(backend.db, owner.id)).toEqual(1);
  });

  it("should go back to the password when the second step expired", async () => {
    const { backend, logic, setupKey } = await setupSignedOutWithTwoFactor();
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    onTestFinished(() => void vi.useRealTimers());
    await logic.signIn();
    // The SDK keeps the second step for 10 minutes.
    vi.setSystemTime(Date.now() + 11 * 60_000);
    logic.setSecondFactorCode(backend.authenticator.totpCode(setupKey));

    await logic.verifySecondFactor();

    expect(logic.state.verifySecondFactorState).toEqual("error");
    expect(logic.state.verifySecondFactorError).toEqual(
      "The sign-in expired. Sign in again.",
    );
    expect(logic.state.signInStep).toEqual("password");
    expect(logic.state.isSignedIn).toEqual(false);
    expect(await readSessionUserIds(backend.db)).toEqual([]);
  });

  it("should go back to the password when the user cancels the second step", async () => {
    const { backend, logic, owner } = await setupSignedOutWithTwoFactor();
    await logic.signIn();
    logic.setSecondFactorCode("123");

    logic.cancelSecondFactor();

    expect(logic.state.signInStep).toEqual("password");
    expect(logic.state.secondFactorCode).toEqual("");
    expect(logic.state.isSignedIn).toEqual(false);
    expect(await readSessionUserIds(backend.db)).not.toContain(owner.id);
  });

  it("should ask for no code after the operator resets two-factor authentication", async () => {
    const { backend, logic, owner, setupKey } =
      await setupSignedOutWithTwoFactor();
    await logic.signIn();
    logic.setTrustDevice(true);
    logic.setSecondFactorCode(backend.authenticator.totpCode(setupKey));
    await logic.verifySecondFactor();
    expect(await countTrustedBrowsers(backend.db, owner.id)).toEqual(1);

    await backend.logic.authTwoFactor.reset({});

    expect(await readSessionUserIds(backend.db)).toEqual([]);
    expect(await countTrustedBrowsers(backend.db, owner.id)).toEqual(0);
    await logic.refresh();
    expect(logic.state.isSignedIn).toEqual(false);

    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.signIn();

    expect(logic.state.signInStep).toEqual("password");
    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.twoFactorEnabled).toEqual(false);
  });
});
