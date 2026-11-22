import { describe, expect, it } from "vitest";
import { AuthGlobalPlugin } from "./auth-global-plugin.js";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../core/tests/full-application.js";
import type { ErrorCaptureEvent } from "../../core/services/types.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(params, (app) => new AuthGlobalPlugin(app.frontend));
}

describe("Session check errors", () => {
  it.each([401, 503, "offline"] as const)(
    "keeps the session after a %s refresh failure and reports unexpected failures",
    async (failure) => {
      const { logic, frontend, backend, transport, owner } = await setupTest();
      const events: ErrorCaptureEvent[] = [];
      frontend.services.errorCapture.listen((event) => {
        if (event.type === "capture") {
          events.push(event);
        }
      });
      const sessions = await backend.db
        .selectFrom("session")
        .selectAll()
        .execute();
      expect(logic.state.loadSessionState).toBe("success");
      expect(logic.state.isSignedIn).toBe(true);
      expect(
        await backend.db.selectFrom("trackedError").selectAll().execute(),
      ).toEqual([]);
      if (failure === "offline") {
        transport.goOffline();
      } else {
        transport.failNextRequestAtGateway(failure);
      }

      const refresh = logic.refresh();
      expect(logic.state.loadSessionState).toBe("running");
      expect(logic.state.userId).toBe(owner.id);
      await refresh;

      expect(logic.state.loadSessionState).toBe("error");
      expect(logic.state.loadSessionError).toBeTruthy();
      expect(logic.state.isSignedIn).toBe(true);
      expect(events).toHaveLength(failure === 401 ? 0 : 1);
      transport.goOnline();
      await logic.refresh();
      expect(logic.state.loadSessionState).toBe("success");
      expect(
        await backend.db.selectFrom("trackedError").selectAll().execute(),
      ).toEqual([]);
      expect(
        await backend.db.selectFrom("session").selectAll().execute(),
      ).toEqual(sessions);
    },
  );
  it.each([503, "offline"] as const)(
    "keeps an initial %s failure on the session gate without a capture",
    async (failure) => {
      const { logic, frontend, backend, transport } = await setupTest({
        authenticated: false,
        skipInitialization: true,
      });
      const events: ErrorCaptureEvent[] = [];
      frontend.services.errorCapture.listen((event) => {
        events.push(event);
      });
      expect(logic.state.loadSessionState).toBe("pristine");
      expect(logic.state.isSignedIn).toBe(false);
      expect(
        await backend.db.selectFrom("session").selectAll().execute(),
      ).toEqual([]);
      if (failure === "offline") {
        transport.goOffline();
      } else {
        transport.failNextRequestAtGateway(failure);
      }
      const refresh = logic.refresh();
      expect(logic.state.loadSessionState).toBe("running");
      await refresh;
      expect(logic.state.loadSessionState).toBe("error");
      expect(logic.state.loadSessionError).toBeTruthy();
      expect(logic.state.isSignedIn).toBe(false);
      expect(events).toEqual([]);
      expect(
        await backend.db.selectFrom("session").selectAll().execute(),
      ).toEqual([]);
      expect(
        await backend.db.selectFrom("trackedError").selectAll().execute(),
      ).toEqual([]);
    },
  );
});
