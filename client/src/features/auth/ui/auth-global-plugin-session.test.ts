import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "../../api/client/api-client.js";
import { AuthGlobalPlugin } from "./auth-global-plugin.js";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../core/tests/full-application.js";
import { InitializationCancelledError } from "@app/common/features/core/logic/logic";
import {
  hearEvents,
  readSessionUserIds,
} from "./auth-global-plugin-test-support.js";
import { TEST_OWNER_CREDENTIALS } from "../../core/tests/test-owner.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(params, (app) => new AuthGlobalPlugin(app.frontend));
}

interface ObservedRequest {
  method: string;
  pathname: string;
  signal: AbortSignal | undefined;
}

function setupObservedTest(params: LogicTestParams = {}) {
  const requests: ObservedRequest[] = [];
  return setupLogicTest(params, (app) => {
    const observeFetch: typeof globalThis.fetch = (input, init) => {
      const rawUrl = input instanceof Request ? input.url : String(input);
      const url = new URL(rawUrl);
      const method =
        init?.method ?? (input instanceof Request ? input.method : "GET");
      const signal =
        init?.signal ?? (input instanceof Request ? input.signal : undefined);
      requests.push({ method, pathname: url.pathname, signal });
      return app.transport.fetch(input, init);
    };
    const api = createApiClient({
      baseUrl: "http://app.test",
      fetch: observeFetch,
      errorCapture: app.frontend.services.errorCapture,
    });
    return new AuthGlobalPlugin({ ...app.frontend, api });
  }).then((test) => ({ ...test, requests }));
}

describe("AuthGlobalPlugin session tests", () => {
  it("should afford successful sign-out, and tell its listeners", async () => {
    const { backend, logic, owner } = await setupTest();
    const heard = hearEvents(logic);

    expect(logic.state.signOutState).toEqual("pristine");
    expect(logic.state.isSignedIn).toEqual(true);
    expect(await readSessionUserIds(backend.db)).toEqual([owner.id]);

    const signOutP = logic.signOut();
    expect(logic.state.signOutState).toEqual("running");
    expect(heard).toEqual([]);
    await signOutP;

    expect(heard).toEqual([{ type: "signedOut", userId: owner.id }]);
    expect(logic.state.signOutState).toEqual("success");
    expect(logic.state.signOutError).toEqual(null);
    expect(logic.state.isSignedIn).toEqual(false);
    expect(logic.state.userId).toEqual(null);
    expect(logic.state.userEmail).toEqual(null);
    expect(logic.state.userName).toEqual(null);
    expect(await readSessionUserIds(backend.db)).toEqual([]);
  });

  it("should reset the sign-out state after another sign-in", async () => {
    const { backend, logic, owner, transport } = await setupTest();
    await logic.signOut();
    logic.setEmail(owner.email);
    logic.setPassword(TEST_OWNER_CREDENTIALS.password);

    expect(logic.state.signInState).toEqual("pristine");
    expect(logic.state.signOutState).toEqual("success");
    expect(logic.state.isSignedIn).toEqual(false);
    expect(await readSessionUserIds(backend.db)).toEqual([]);

    const held = transport.holdNextRequest();
    const signInP = logic.signIn();
    await held.reached;
    expect(logic.state.signInState).toEqual("running");
    expect(logic.state.signOutState).toEqual("success");
    expect(logic.state.isSignedIn).toEqual(false);
    expect(await readSessionUserIds(backend.db)).toEqual([]);
    held.release();
    await signInP;

    expect(logic.state.signInState).toEqual("success");
    expect(logic.state.signInError).toEqual(null);
    expect(logic.state.signOutState).toEqual("pristine");
    expect(logic.state.isSignedIn).toEqual(true);
    expect(await readSessionUserIds(backend.db)).toEqual([owner.id]);
  });

  it("should set the error state and stay signed in when sign-out cannot reach the backend", async () => {
    const { backend, logic, owner, transport } = await setupTest();
    const heard = hearEvents(logic);
    transport.goOffline();

    const signOutP = logic.signOut();
    expect(logic.state.signOutState).toEqual("running");
    await signOutP;

    expect(logic.state.signOutState).toEqual("error");
    expect(logic.state.signOutError).toEqual(
      "No connection. Check your internet connection and try again.",
    );
    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.userName).toEqual(owner.name);
    expect(heard).toEqual([]);
    expect(await readSessionUserIds(backend.db)).toEqual([owner.id]);
  });

  it("should not restore access when an old session check answers after sign-out", async () => {
    const { backend, logic, transport } = await setupTest();
    const held = transport.holdNextResponse();

    const refreshP = logic.refresh();
    await held.reached;
    expect(logic.state.loadSessionState).toEqual("running");
    expect(logic.state.isSignedIn).toEqual(true);

    await logic.signOut();
    held.release();
    await refreshP;

    expect(logic.state.loadSessionState).toEqual("success");
    expect(logic.state.isSignedIn).toEqual(false);
    expect(logic.state.userName).toEqual(null);
    expect(await readSessionUserIds(backend.db)).toEqual([]);
  });

  it("should stay signed out after a connection failure, then load the session on retry", async () => {
    const { logic, owner, transport } = await setupTest({
      skipInitialization: true,
    });
    transport.goOffline();

    expect(logic.state.loadSessionState).toEqual("pristine");
    expect(logic.state.isSignedIn).toEqual(false);

    const initializeP = logic.initialize();
    await initializeP;

    expect(logic.state.loadSessionState).toEqual("error");
    expect(logic.state.loadSessionError).toEqual(
      "No connection. Check your internet connection and try again.",
    );
    expect(logic.state.isSignedIn).toEqual(false);
    expect(logic.state.userName).toEqual(null);

    transport.goOnline();
    const refreshP = logic.refresh();
    expect(logic.state.loadSessionState).toEqual("running");
    expect(logic.state.loadSessionError).toEqual(null);
    await refreshP;

    expect(logic.state.loadSessionState).toEqual("success");
    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.userName).toEqual(owner.name);
  });

  it("should stay signed in when a session check has no connection, then check again", async () => {
    const { logic, owner, transport } = await setupTest();
    transport.goOffline();

    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.loadSessionState).toEqual("success");

    const refreshP = logic.refresh();
    expect(logic.state.loadSessionState).toEqual("running");
    await refreshP;

    expect(logic.state.loadSessionState).toEqual("error");
    expect(logic.state.loadSessionError).toEqual(
      "No connection. Check your internet connection and try again.",
    );
    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.userId).toEqual(owner.id);
    expect(logic.state.userName).toEqual(owner.name);

    transport.goOnline();
    await logic.refresh();

    expect(logic.state.loadSessionState).toEqual("success");
    expect(logic.state.loadSessionError).toEqual(null);
    expect(logic.state.isSignedIn).toEqual(true);
  });

  it("should stay signed in when a gateway fails a session check", async () => {
    const { logic, owner, transport } = await setupTest();
    transport.failNextRequestAtGateway(503);

    expect(logic.state.isSignedIn).toEqual(true);

    await logic.refresh();

    expect(logic.state.loadSessionState).toEqual("error");
    expect(logic.state.loadSessionError).toEqual(
      "Request failed with status 503",
    );
    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.userId).toEqual(owner.id);
  });

  it("should stay signed in when a gateway answers 401 to a page's request", async () => {
    const { frontend, logic, transport } = await setupTest();
    transport.failNextRequestAtGateway(401);

    expect(logic.state.isSignedIn).toEqual(true);

    // A page's Logic sends a request like this one.
    const response = await frontend.api.me.$get();

    expect(response.status).toEqual(401);
    expect(logic.state.isSignedIn).toEqual(true);
  });

  it("should stay signed in when a gateway answers 401 to a session check", async () => {
    const { logic, transport } = await setupTest();
    transport.failNextRequestAtGateway(401);

    expect(logic.state.isSignedIn).toEqual(true);

    await logic.refresh();

    expect(logic.state.loadSessionState).toEqual("error");
    expect(logic.state.isSignedIn).toEqual(true);
  });

  it("should stay signed in when the database fails a session check", async () => {
    const { backend, logic, owner } = await setupTest();
    await backend.db.destroy();

    expect(logic.state.isSignedIn).toEqual(true);

    await logic.refresh();

    expect(logic.state.loadSessionState).toEqual("error");
    expect(logic.state.loadSessionError).toEqual(
      "The service is not available. Try again later.",
    );
    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.userId).toEqual(owner.id);
  });

  it("should check the session again when the window regains focus", async () => {
    const { backend, frontend, logic } = await setupTest();
    await backend.db.deleteFrom("session").execute();

    expect(logic.state.isSignedIn).toEqual(true);

    frontend.services.windowFocus.focus();
    expect(logic.state.loadSessionState).toEqual("running");
    await vi.waitFor(() =>
      expect(logic.state.loadSessionState).toEqual("success"),
    );

    expect(logic.state.isSignedIn).toEqual(false);
    expect(logic.state.userName).toEqual(null);
  });

  it("should sign out when another request finds that the session has ended", async () => {
    const { backend, frontend, logic } = await setupTest();
    const heard = hearEvents(logic);
    await backend.db
      .updateTable("session")
      .set({ expiresAt: new Date(0) })
      .execute();

    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.loadSessionState).toEqual("success");

    // A page's Logic sends a request like this one. This Logic sends nothing,
    // and only hears from the API client that the backend refused the session.
    const response = await frontend.api.me.$get();

    expect(response.status).toEqual(401);
    expect(logic.state.isSignedIn).toEqual(false);
    expect(logic.state.userId).toEqual(null);
    expect(logic.state.userEmail).toEqual(null);
    expect(logic.state.userName).toEqual(null);
    expect(logic.state.loadSessionState).toEqual("success");
    // The user did not sign out, so no listener removes the user's data.
    expect(heard).toEqual([]);
  });

  it("should cancel a session check that is in flight when cleanup starts", async () => {
    const { logic, transport } = await setupTest({ skipInitialization: true });
    const held = transport.holdNextRequest();

    const initializeP = logic.initialize();
    await held.reached;
    expect(logic.state.loadSessionState).toEqual("running");

    const cleanupP = logic.cleanup();
    await expect(initializeP).rejects.toBeInstanceOf(
      InitializationCancelledError,
    );
    await cleanupP;

    // State stops changing once cleanup starts, so the cancelled check
    // records neither an outcome nor an error.
    expect(logic.state.loadSessionState).toEqual("running");
    expect(logic.state.loadSessionError).toEqual(null);
    expect(logic.state.isSignedIn).toEqual(false);
  });

  it("should abort in-flight session and sign-up status reads on cleanup and reload on restart", async () => {
    const { logic, owner, requests, transport } = await setupObservedTest({
      accountMode: "openSignUp",
      skipInitialization: true,
    });
    const heldFirst = transport.holdNextRequest();
    const heldSecond = transport.holdNextRequest();

    const initializeP = logic.initialize();
    await Promise.all([heldFirst.reached, heldSecond.reached]);

    expect(requests).toHaveLength(2);
    const sessionRequest = requests.find(
      (request) => request.pathname === "/api/me",
    );
    const signUpRequest = requests.find(
      (request) => request.pathname === "/api/sign-up",
    );
    expect(sessionRequest?.signal?.aborted).toBe(false);
    expect(signUpRequest?.signal?.aborted).toBe(false);

    const cleanupP = logic.cleanup();
    expect(sessionRequest?.signal?.aborted).toBe(true);
    expect(signUpRequest?.signal?.aborted).toBe(true);
    await expect(initializeP).rejects.toBeInstanceOf(
      InitializationCancelledError,
    );
    await cleanupP;
    heldFirst.release();
    heldSecond.release();

    expect(logic.state.loadSessionError).toEqual(null);
    expect(logic.state.loadSignUpStatusError).toEqual(null);
    expect(logic.state.isSignedIn).toEqual(false);
    expect(logic.state.isSignUpOpen).toEqual(false);

    await logic.initialize();

    expect(requests).toHaveLength(4);
    expect(logic.state.loadSessionState).toEqual("success");
    expect(logic.state.loadSessionError).toEqual(null);
    expect(logic.state.isSignedIn).toEqual(true);
    expect(logic.state.userName).toEqual(owner.name);
    expect(logic.state.loadSignUpStatusState).toEqual("success");
    expect(logic.state.loadSignUpStatusError).toEqual(null);
    expect(logic.state.isSignUpOpen).toEqual(true);
  });

  it("should abort an in-flight session refresh when another request rejects the session", async () => {
    const { backend, frontend, logic, requests, transport } =
      await setupObservedTest();
    const held = transport.holdNextResponse();

    const refreshP = logic.refresh();
    await held.reached;
    const refreshRequest = requests.at(-1);
    expect(refreshRequest?.pathname).toEqual("/api/me");
    expect(refreshRequest?.signal?.aborted).toBe(false);

    await backend.db.deleteFrom("session").execute();
    const rejected = await frontend.api.me.$get();
    expect(rejected.status).toEqual(401);
    expect(refreshRequest?.signal?.aborted).toBe(true);

    held.release();
    await refreshP;

    expect(logic.state.loadSessionState).toEqual("success");
    expect(logic.state.loadSessionError).toEqual(null);
    expect(logic.state.isSignedIn).toEqual(false);
    expect(logic.state.userId).toEqual(null);
  });
});
