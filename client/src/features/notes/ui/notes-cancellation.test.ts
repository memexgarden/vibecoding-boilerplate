import { describe, expect, it } from "vitest";
import { createApiClient } from "../../api/client/api-client.js";
import {
  setupLogicTest,
  type FullApplication,
} from "../../core/tests/full-application.js";
import { NotesGlobalPlugin } from "./notes-global-plugin.js";

interface ObservedRequest {
  method: string;
  pathname: string;
  signal: AbortSignal | undefined;
}

function setupTest() {
  const requests: ObservedRequest[] = [];
  return setupLogicTest({}, (app) => {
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
    return new NotesGlobalPlugin({ ...app.frontend, api });
  }).then((test) => ({ ...test, requests }));
}

async function seedNote(
  { frontend }: Pick<FullApplication, "frontend">,
  content: { title: string; body: string },
) {
  const response = await frontend.api.notes.$post({ json: content });
  if (response.status !== 201) {
    throw new Error("Seeding a note failed");
  }
  const note = (await response.json()).changes.notes?.upsert?.[0];
  if (!note) {
    throw new Error("The created note is not in the changes");
  }
  return note;
}

function countRequests(
  { backend }: Pick<FullApplication, "backend">,
  method: string,
  path: string,
) {
  return backend.services.logger.entries.filter(
    ({ message, fields }) =>
      message === "Request handled" &&
      fields?.["method"] === method &&
      fields["path"] === path,
  ).length;
}

function requireRequestSignal(
  requests: ObservedRequest[],
  index: number,
): AbortSignal {
  const request = requests[index];
  if (!request?.signal) {
    throw new Error(`Expected request ${index} to carry an AbortSignal`);
  }
  return request.signal;
}

const FIRST = { title: "First", body: "The first note" };

describe("Notes shared read cancellation", () => {
  it("keeps the shared read transport alive when one of two consumers releases", async () => {
    const app = await setupTest();
    const { logic, requests, transport } = app;
    const first = await seedNote(app, FIRST);

    const held = transport.holdNextRequest();
    const releaseFirst = logic.reader.holdNotes();
    const firstRead = logic.reader.ensureNotes();
    const releaseSecond = logic.reader.holdNotes();
    const secondRead = logic.reader.ensureNotes();

    expect(secondRead).toBe(firstRead);
    await held.reached;

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      method: "GET",
      pathname: "/api/notes",
    });
    const signal = requireRequestSignal(requests, 0);
    expect(signal.aborted).toBe(false);
    expect(countRequests(app, "GET", "/api/notes")).toEqual(0);

    releaseFirst();
    expect(signal.aborted).toBe(false);
    expect(logic.state.loadNotesState).toEqual("running");
    expect(logic.state.notes).toEqual(null);

    held.release();
    await Promise.all([firstRead, secondRead]);

    expect(signal.aborted).toBe(false);
    expect(logic.state.loadNotesState).toEqual("success");
    expect(logic.state.loadNotesError).toEqual(null);
    expect(logic.state.notes).toEqual([first]);
    expect(countRequests(app, "GET", "/api/notes")).toEqual(1);

    // The remaining consumer still holds the list, so a second ensure reuses it.
    await logic.reader.ensureNotes();
    expect(requests).toHaveLength(1);
    expect(countRequests(app, "GET", "/api/notes")).toEqual(1);
    releaseSecond();
  });

  it("drops queued note reads when the session resets", async () => {
    const { logic, requests, transport } = await setupTest();
    const held = transport.holdNextRequest();
    const first = logic.reader.ensureNote(crypto.randomUUID());
    await held.reached;
    const second = logic.reader.ensureNote(crypto.randomUUID());
    logic.reset();
    await Promise.all([first, second]);
    held.release();

    expect(requests).toHaveLength(1);
    expect(logic.state.loadNoteState).toBe("pristine");
  });

  it.each(["request", "response"] as const)(
    "aborts a held %s on reset and leaves the new session pristine",
    async (stage) => {
      const app = await setupTest();
      const { logic, requests, transport } = app;
      const first = await seedNote(app, FIRST);
      const held =
        stage === "request"
          ? transport.holdNextRequest()
          : transport.holdNextResponse();
      const releaseFirst = logic.reader.holdNotes();
      const firstRead = logic.reader.ensureNotes();
      const releaseSecond = logic.reader.holdNotes();
      const secondRead = logic.reader.ensureNotes();
      await held.reached;
      const signal = requireRequestSignal(requests, 0);

      releaseFirst();
      expect(signal.aborted).toBe(false);
      logic.reset();
      expect(signal.aborted).toBe(true);
      await Promise.all([firstRead, secondRead]);
      held.release();
      releaseSecond();

      expect(countRequests(app, "GET", "/api/notes")).toBe(
        stage === "request" ? 0 : 1,
      );
      expect(logic.state).toMatchObject({
        notes: null,
        loadNotesError: null,
        loadNotesState: "pristine",
      });

      await logic.reader.ensureNotes();
      expect(requests).toHaveLength(2);
      expect(logic.state.loadNotesState).toBe("success");
      expect(logic.state.notes).toEqual([first]);
    },
  );
});
