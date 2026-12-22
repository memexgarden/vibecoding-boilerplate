import { describe, expect, it } from "vitest";
import { TwoFactorSetupLogic } from "./two-factor-setup-logic.js";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../core/tests/full-application.js";
import { TEST_OWNER_CREDENTIALS } from "../../core/tests/test-owner.js";
import { readTwoFactor } from "./auth-global-plugin-test-support.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(
    { backendOptions: { twoFactor: "optional" }, ...params },
    (app) =>
      new TwoFactorSetupLogic({
        storage: {},
        services: { clipboard: app.frontend.services.clipboard },
        api: {},
        auth: app.global.plugins.auth.reader,
      }),
  );
}

describe("TwoFactorSetupLogic tests", () => {
  it("should show a setup key and backup codes after the password", async () => {
    const { backend, logic, owner } = await setupTest();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);

    expect(logic.state.totpUri).toEqual(null);
    expect(await readTwoFactor(backend.db, owner.id)).toEqual({
      enabled: false,
      secrets: [],
    });

    const startP = logic.start();
    expect(logic.state.startState).toEqual("running");
    await startP;

    expect(logic.state.startState).toEqual("success");
    expect(logic.state.totpUri).toMatch(/^otpauth:\/\/totp\//);
    expect(logic.state.setupKey).toMatch(/^[A-Z2-7]+$/);
    expect(logic.state.backupCodes).toHaveLength(10);
    expect(logic.state.password).toEqual("");
    // The account asks for no code until the user confirms the app.
    const stored = await readTwoFactor(backend.db, owner.id);
    expect(stored.enabled).toEqual(false);
    expect(stored.secrets.map((secret) => secret.verified)).toEqual([false]);
  });

  it("should refuse a wrong password at its field", async () => {
    const { backend, logic, owner } = await setupTest();
    logic.setPassword("wrong-password");

    await logic.start();

    expect(logic.state.startState).toEqual("error");
    expect(logic.state.startFieldErrors).toEqual({
      password: "The password is not correct",
    });
    expect(logic.state.totpUri).toEqual(null);
    expect(logic.state.backupCodes).toEqual([]);
    expect(await readTwoFactor(backend.db, owner.id)).toEqual({
      enabled: false,
      secrets: [],
    });
  });

  it("should turn on two-factor authentication with the first code", async () => {
    const { backend, global, logic, owner } = await setupTest();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.start();
    logic.setCode(backend.authenticator.totpCode(logic.state.setupKey ?? ""));

    const confirmP = logic.confirm();
    expect(logic.state.confirmState).toEqual("running");
    await confirmP;

    expect(logic.state.confirmState).toEqual("success");
    expect(logic.state.totpUri).toEqual(null);
    expect(logic.state.setupKey).toEqual(null);
    expect(logic.state.backupCodes).toEqual([]);
    expect(global.plugins.auth.state.twoFactorEnabled).toEqual(true);
    const stored = await readTwoFactor(backend.db, owner.id);
    expect(stored.enabled).toEqual(true);
    expect(stored.secrets.map((secret) => secret.verified)).toEqual([true]);
  });

  it("should refuse a wrong first code and keep the setup on the screen", async () => {
    const { backend, global, logic, owner } = await setupTest();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.start();
    const { setupKey, backupCodes } = logic.state;
    logic.setCode(backend.authenticator.wrongTotpCode(setupKey ?? ""));

    await logic.confirm();

    expect(logic.state.confirmState).toEqual("error");
    expect(logic.state.confirmFieldErrors).toEqual({
      code: "The code is not correct",
    });
    expect(logic.state.setupKey).toEqual(setupKey);
    expect(logic.state.backupCodes).toEqual(backupCodes);
    expect(global.plugins.auth.state.twoFactorEnabled).toEqual(false);
    expect((await readTwoFactor(backend.db, owner.id)).enabled).toEqual(false);
  });

  it("should replace the backup codes", async () => {
    const { backend, logic, owner } = await setupTest();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.start();
    const firstCodes = logic.state.backupCodes;
    logic.setCode(backend.authenticator.totpCode(logic.state.setupKey ?? ""));
    await logic.confirm();
    const before = await readTwoFactor(backend.db, owner.id);
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);

    const replaceP = logic.replaceBackupCodes();
    expect(logic.state.replaceBackupCodesState).toEqual("running");
    await replaceP;

    expect(logic.state.replaceBackupCodesState).toEqual("success");
    expect(logic.state.backupCodes).toHaveLength(10);
    expect(logic.state.backupCodes).not.toEqual(firstCodes);
    expect(logic.state.password).toEqual("");
    const after = await readTwoFactor(backend.db, owner.id);
    expect(after.secrets[0]?.backupCodes).not.toEqual(
      before.secrets[0]?.backupCodes,
    );

    logic.closeBackupCodes();
    expect(logic.state.backupCodes).toEqual([]);
  });

  it("should refuse new backup codes without the correct password", async () => {
    const { backend, logic, owner } = await setupTest();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.start();
    logic.setCode(backend.authenticator.totpCode(logic.state.setupKey ?? ""));
    await logic.confirm();
    const before = await readTwoFactor(backend.db, owner.id);
    logic.setPassword("wrong-password");

    await logic.replaceBackupCodes();

    expect(logic.state.replaceBackupCodesState).toEqual("error");
    expect(logic.state.replaceBackupCodesFieldErrors).toEqual({
      password: "The password is not correct",
    });
    expect(logic.state.backupCodes).toEqual([]);
    expect(await readTwoFactor(backend.db, owner.id)).toEqual(before);
  });

  it("should open the app only after the setup when the setting requires it", async () => {
    const { backend, global, logic } = await setupTest({
      backendOptions: { twoFactor: "required" },
    });
    await global.plugins.auth.refresh();

    expect(global.plugins.auth.state.isSignedIn).toEqual(true);
    expect(global.plugins.auth.state.twoFactorSetupRequired).toEqual(true);

    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.start();
    logic.setCode(backend.authenticator.totpCode(logic.state.setupKey ?? ""));
    await logic.confirm();

    expect(logic.state.confirmState).toEqual("success");
    expect(global.plugins.auth.state.twoFactorSetupRequired).toEqual(false);
  });

  it("should keep the setup when the connection fails", async () => {
    const { backend, logic, owner, transport } = await setupTest();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.start();
    const { setupKey } = logic.state;
    logic.setCode(backend.authenticator.totpCode(setupKey ?? ""));
    transport.goOffline();

    await logic.confirm();

    expect(logic.state.confirmState).toEqual("error");
    expect(logic.state.setupKey).toEqual(setupKey);
    expect((await readTwoFactor(backend.db, owner.id)).enabled).toEqual(false);
  });

  it("should copy the setup key and the backup codes", async () => {
    const { frontend, logic } = await setupTest();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.start();
    const { setupKey, backupCodes } = logic.state;

    expect(logic.state.copied).toEqual(null);
    expect(frontend.services.clipboard.texts).toEqual([]);

    const copyP = logic.copy("setupKey");
    expect(logic.state.copyState).toEqual("running");
    await copyP;

    expect(logic.state.copyState).toEqual("success");
    expect(logic.state.copied).toEqual("setupKey");
    await logic.copy("backupCodes");
    expect(logic.state.copied).toEqual("backupCodes");
    expect(frontend.services.clipboard.texts).toEqual([
      setupKey,
      backupCodes.join("\n"),
    ]);
  });

  it("should show the error when the browser refuses the clipboard", async () => {
    const { frontend, logic } = await setupTest();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.start();
    frontend.services.clipboard.refuseNextWrite();

    await logic.copy("setupKey");

    expect(logic.state.copyState).toEqual("error");
    expect(logic.state.copyError).not.toEqual(null);
    expect(logic.state.copied).toEqual(null);
    expect(frontend.services.clipboard.texts).toEqual([]);
    expect(logic.state.setupKey).not.toEqual(null);
  });

  it("should start again at the password and keep the account without two-factor authentication", async () => {
    const { backend, logic, owner } = await setupTest();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.start();
    logic.setCode("123");

    expect(logic.state.setupKey).not.toEqual(null);

    logic.cancel();

    expect(logic.state.totpUri).toEqual(null);
    expect(logic.state.setupKey).toEqual(null);
    expect(logic.state.backupCodes).toEqual([]);
    expect(logic.state.code).toEqual("");
    expect(logic.state.startState).toEqual("pristine");
    expect((await readTwoFactor(backend.db, owner.id)).enabled).toEqual(false);
  });
});
