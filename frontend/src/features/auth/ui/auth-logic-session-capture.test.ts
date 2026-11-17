import { describe, expect, it } from "vitest";
import { AuthLogic } from "./auth-logic.js";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../core/tests/full-application.js";
import type { ErrorCaptureEvent } from "../../core/services/types.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(params, (app) => new AuthLogic(app.frontend));
}

describe("Session check errors", () => {
  it.each([401, 503, "offline"] as const)(
    "keeps a %s failure on the page without a capture",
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
      expect(events).toEqual([]);
      expect(
        await backend.db.selectFrom("trackedError").selectAll().execute(),
      ).toEqual([]);
      expect(
        await backend.db.selectFrom("session").selectAll().execute(),
      ).toEqual(sessions);
    },
  );
});
