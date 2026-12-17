import { describe, expect, it } from "vitest";
import { NotesLogic } from "./notes-logic.js";
import {
  setupLogicTest,
  type FullApplication,
} from "../../core/tests/full-application.js";

function setupTest() {
  return setupLogicTest({ skipInitialization: true }, async (app) => {
    await app.global.plugins.notes.initialize();
    return new NotesLogic({
      ...app.frontend,
      userId: app.owner.id,
      authEvents: app.global.plugins.auth.reader.events,
      notes: app.global.plugins.notes.reader,
    });
  });
}

async function seedNote(
  { frontend }: Pick<FullApplication, "frontend">,
  title: string,
) {
  const response = await frontend.api.notes.$post({
    json: { title, body: `The ${title} note` },
  });
  if (response.status !== 201) {
    throw new Error("Seeding a note failed");
  }
  const note = (await response.json()).changes.notes?.upsert?.[0];
  if (!note) {
    throw new Error("The created note is not in the changes");
  }
  return note;
}

const MISSING = "This note does not exist";

describe("NotesLogic missing note errors", () => {
  it("should combine the delete errors with the global list, and tell its subscribers only of a changed result", async () => {
    const app = await setupTest();
    const { backend, logic, transport } = app;
    const first = await seedNote(app, "first");
    const second = await seedNote(app, "second");
    const third = await seedNote(app, "third");
    await logic.initialize();
    const { missingNoteErrors } = logic;
    expect(missingNoteErrors.read()).toEqual([]);

    const calls = { a: 0, b: 0 };
    const stopA = missingNoteErrors.subscribe(() => calls.a++);
    const stopB = missingNoteErrors.subscribe(() => calls.b++);

    // The backend no longer has the second note. Its delete removes it from
    // the global list at once, and the failure adds the local error.
    await backend.db.deleteFrom("note").where("id", "=", second.id).execute();
    const held = transport.holdNextRequest();
    const removeP = logic.remove(second.id);
    await held.reached;
    expect(missingNoteErrors.read()).toEqual([]);
    expect(calls).toEqual({ a: 0, b: 0 });
    held.release();
    expect(await removeP).toBe(false);

    const missing = missingNoteErrors.read();
    expect(missing).toEqual([{ noteId: second.id, error: MISSING }]);
    expect(missingNoteErrors.read()).toBe(missing);
    expect(calls).toEqual({ a: 1, b: 1 });

    // A delete of a listed note changes the list, but not the result.
    expect(await logic.remove(first.id)).toBe(true);
    // A failed delete puts its note back, and its row shows the error.
    transport.goOffline();
    expect(await logic.remove(third.id)).toBe(false);
    transport.goOnline();
    expect(logic.plugins.saves.state.errorsByKey).toHaveProperty(third.id);
    expect(missingNoteErrors.read()).toBe(missing);
    expect(calls).toEqual({ a: 1, b: 1 });

    // After the last subscriber leaves, a read is still current.
    stopA();
    stopB();
    const retryP = logic.remove(second.id);
    expect(missingNoteErrors.read()).toEqual([]);
    await retryP;
    expect(missingNoteErrors.read()).toEqual([
      { noteId: second.id, error: MISSING },
    ]);
    expect(calls).toEqual({ a: 1, b: 1 });

    // A new subscriber gets the changes again.
    let resubscribed = 0;
    const stop = missingNoteErrors.subscribe(() => resubscribed++);
    const secondRetryP = logic.remove(second.id);
    expect(missingNoteErrors.read()).toEqual([]);
    await secondRetryP;
    expect(resubscribed).toBe(2);
    stop();
  });
});
