import { describe, expect, it } from "vitest";
import { TwoFactorSetupLogic } from "./two-factor-setup-logic.js";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../core/tests/full-application.js";
import { TEST_OWNER_CREDENTIALS } from "../../core/tests/test-owner.js";
import { readTwoFactor } from "./auth-global-plugin-test-support.js";

function setupTest(params: LogicTestParams) {
  return setupLogicTest(
    params,
    (app) =>
      new TwoFactorSetupLogic({
        storage: {},
        services: { clipboard: app.frontend.services.clipboard },
        api: {},
        auth: app.global.plugins.auth.reader,
      }),
  );
}

describe("two-factor setting tests", () => {
  it("should offer no setup and gate no route when the setting is off", async () => {
    const { backend, frontend, global, logic, owner } = await setupTest({
      backendOptions: { twoFactor: "off" },
    });
    await global.plugins.auth.refresh();
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);

    await logic.start();

    expect(global.plugins.auth.state.twoFactorMode).toEqual("off");
    expect(global.plugins.auth.state.twoFactorSetupRequired).toEqual(false);
    expect(logic.state.startState).toEqual("error");
    expect(logic.state.startError).toEqual("Two-factor authentication is off");
    expect(logic.state.totpUri).toEqual(null);
    expect(await readTwoFactor(backend.db, owner.id)).toEqual({
      enabled: false,
      secrets: [],
    });
    const notes = await frontend.api.notes.$get(undefined);
    expect(notes.status).toEqual(200);
  });

  it("should refuse the confirmation when the setting is off", async () => {
    const { global } = await setupTest({
      backendOptions: { twoFactor: "off" },
    });
    await global.plugins.auth.refresh();

    await expect(
      global.plugins.auth.reader.confirmTwoFactorSetup("123456"),
    ).rejects.toThrow("Two-factor authentication is off");

    expect(global.plugins.auth.state.twoFactorEnabled).toEqual(false);
  });

  it("should let the user set it up and gate no route when the setting is optional", async () => {
    const { backend, frontend, global, logic } = await setupTest({
      backendOptions: { twoFactor: "optional" },
    });
    await global.plugins.auth.refresh();

    expect(global.plugins.auth.state.twoFactorMode).toEqual("optional");
    expect(global.plugins.auth.state.twoFactorSetupRequired).toEqual(false);
    expect((await frontend.api.notes.$get(undefined)).status).toEqual(200);

    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.start();
    logic.setCode(backend.authenticator.totpCode(logic.state.setupKey ?? ""));
    await logic.confirm();

    expect(logic.state.confirmState).toEqual("success");
    expect(global.plugins.auth.state.twoFactorEnabled).toEqual(true);
    expect(global.plugins.auth.state.twoFactorSetupRequired).toEqual(false);
    expect((await frontend.api.notes.$get(undefined)).status).toEqual(200);
  });

  it("should refuse a later route until the setup ends when the setting is required", async () => {
    const { backend, frontend, global, logic } = await setupTest({
      backendOptions: { twoFactor: "required" },
    });
    await global.plugins.auth.refresh();

    expect(global.plugins.auth.state.twoFactorMode).toEqual("required");
    expect(global.plugins.auth.state.twoFactorSetupRequired).toEqual(true);
    const refused = await frontend.api.notes.$get(undefined, {
      init: { capture: false },
    });
    expect(refused.status).toEqual(403);
    expect(await refused.json()).toMatchObject({
      error: {
        code: "FORBIDDEN",
        message: "Set up two-factor authentication first",
      },
    });

    logic.setPassword(TEST_OWNER_CREDENTIALS.password);
    await logic.start();
    logic.setCode(backend.authenticator.totpCode(logic.state.setupKey ?? ""));
    await logic.confirm();

    expect(global.plugins.auth.state.twoFactorSetupRequired).toEqual(false);
    expect((await frontend.api.notes.$get(undefined)).status).toEqual(200);
  });
});
