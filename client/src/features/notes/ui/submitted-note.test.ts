import { describe, expect, it, onTestFinished } from "vitest";
import { NoteEditLogic } from "./note-edit-logic.js";
import { NotesLogic } from "./notes-logic.js";
import {
  setupLogicTest,
  type FullApplication,
  type LogicTestParams,
  type TestDatabase,
} from "../../core/tests/full-application.js";

const FIRST = { title: "First", body: "The first note" };
const SECOND = { title: "Second", body: "The second note" };
const SAVED = { title: "Saved title", body: "Saved body" };
const CHANGED = { title: "Changed title", body: "Changed body" };
const NEWER = { title: "Newer title", body: "Newer body" };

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

function setupNotesTest(params: LogicTestParams = {}) {
  return setupLogicTest(params, async (app) => {
    await app.global.plugins.notes.initialize();
    return new NotesLogic({
      ...app.frontend,
      userId: app.owner.id,
      authEvents: app.global.plugins.auth.reader.events,
      notes: app.global.plugins.notes.reader,
    });
  }).then((test) => ({ ...test, notes: test.global.plugins.notes }));
}

async function setupEditTest(params: LogicTestParams = {}) {
  let noteId = "";
  const test = await setupLogicTest(params, async (app) => {
    await app.global.plugins.notes.initialize();
    noteId = (await seedNote(app, SAVED)).id;
    return new NoteEditLogic({
      ...app.frontend,
      userId: app.owner.id,
      authEvents: app.global.plugins.auth.reader.events,
      notes: app.global.plugins.notes.reader,
      noteId,
    });
  });
  return {
    ...test,
    notes: test.global.plugins.notes,
    noteId,
    draftKey: `notes.draft.${test.owner.id}.${noteId}`,
  };
}

function newNoteDraftKey({ owner }: Pick<FullApplication, "owner">) {
  return `notes.draft.${owner.id}.new`;
}

function openNotesLogic(
  app: Pick<FullApplication, "frontend" | "global" | "owner">,
) {
  const logic = new NotesLogic({
    ...app.frontend,
    userId: app.owner.id,
    authEvents: app.global.plugins.auth.reader.events,
    notes: app.global.plugins.notes.reader,
  });
  onTestFinished(() => logic.cleanup());
  return logic;
}

function openEditLogic(
  app: Pick<FullApplication, "frontend" | "global" | "owner">,
  noteId: string,
) {
  const logic = new NoteEditLogic({
    ...app.frontend,
    userId: app.owner.id,
    authEvents: app.global.plugins.auth.reader.events,
    notes: app.global.plugins.notes.reader,
    noteId,
  });
  onTestFinished(() => logic.cleanup());
  return logic;
}

function readNotes(db: TestDatabase) {
  return db
    .selectFrom("note")
    .select(["id", "title", "body"])
    .orderBy("createdAt")
    .execute();
}

function readNoteTimes(db: TestDatabase, id: string) {
  return db
    .selectFrom("note")
    .select(["createdAt", "updatedAt"])
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
}

describe("Submitted note writes after page close", () => {
  it("reconciles a created note and removes its submitted draft after page close", async () => {
    const app = await setupNotesTest();
    const { backend, frontend, logic, notes, transport } = app;
    logic.plugins.draft.setTitle(FIRST.title);
    logic.plugins.draft.setBody(FIRST.body);

    const held = transport.holdNextResponse();
    const createP = logic.create();
    await held.reached;
    expect(await readNotes(backend.db)).toMatchObject([FIRST]);
    expect(notes.state.notes).toEqual([]);

    await logic.cleanup();
    held.release();
    await createP;

    expect(notes.state.notes).toMatchObject([FIRST]);
    expect(await readNotes(backend.db)).toEqual([
      { id: notes.state.notes?.[0]?.id, ...FIRST },
    ]);
    expect(frontend.browserStorage.getItem(newNoteDraftKey(app))).toEqual(null);
  });

  it("preserves a different draft written through another tab's storage", async () => {
    const app = await setupNotesTest();
    const { frontend, logic, transport } = app;
    logic.plugins.draft.setTitle(FIRST.title);
    const held = transport.holdNextResponse();
    const pending = logic.create();
    await held.reached;
    const key = newNoteDraftKey(app);
    frontend.browserStorage.setItem(key, JSON.stringify(SECOND));
    held.release();
    await pending;

    expect(frontend.browserStorage.getItem(key)).toBe(JSON.stringify(SECOND));
    expect(logic.plugins.draft.state.title).toBe("");
  });

  it("finishes an edit while preserving a different draft from another tab", async () => {
    const { draftKey, frontend, logic, transport } = await setupEditTest();
    logic.plugins.draft.setTitle(CHANGED.title);
    const held = transport.holdNextResponse();
    const pending = logic.save();
    await held.reached;
    frontend.browserStorage.setItem(draftKey, JSON.stringify(NEWER));
    held.release();
    await pending;

    expect(frontend.browserStorage.getItem(draftKey)).toBe(
      JSON.stringify(NEWER),
    );
    expect(logic.state.isDone).toBe(true);
  });

  it("keeps a newer create draft when an older create finishes after reopen", async () => {
    const app = await setupNotesTest();
    const { backend, frontend, logic, notes, transport } = app;
    logic.plugins.draft.setTitle(FIRST.title);
    logic.plugins.draft.setBody(FIRST.body);

    const held = transport.holdNextResponse();
    const createP = logic.create();
    await held.reached;
    await logic.cleanup();

    const reopened = openNotesLogic(app);
    await reopened.initialize();
    reopened.plugins.draft.setTitle(SECOND.title);
    reopened.plugins.draft.setBody(SECOND.body);

    held.release();
    await createP;

    expect(notes.state.notes).toMatchObject([FIRST]);
    expect(await readNotes(backend.db)).toMatchObject([FIRST]);
    expect(reopened.plugins.draft.state).toEqual({
      ...SECOND,
      isRestored: true,
    });
    expect(frontend.browserStorage.getItem(newNoteDraftKey(app))).toEqual(
      JSON.stringify(SECOND),
    );
  });

  it("clears a restarted create form when its submitted create finished while closed", async () => {
    const app = await setupNotesTest();
    const { frontend, logic, notes, transport } = app;
    logic.plugins.draft.setTitle(FIRST.title);
    logic.plugins.draft.setBody(FIRST.body);

    const held = transport.holdNextResponse();
    const createP = logic.create();
    await held.reached;

    await logic.cleanup();
    held.release();
    await createP;
    await logic.initialize();

    expect(notes.state.notes).toMatchObject([FIRST]);
    expect(logic.state.createState).toEqual("pristine");
    expect(logic.plugins.draft.state).toEqual({
      title: "",
      body: "",
      isRestored: false,
    });
    expect(frontend.browserStorage.getItem(newNoteDraftKey(app))).toEqual(null);
  });

  it("clears storage and an unedited reopened create form when an older create finishes", async () => {
    const app = await setupNotesTest();
    const { frontend, logic, notes, transport } = app;
    logic.plugins.draft.setTitle(FIRST.title);
    logic.plugins.draft.setBody(FIRST.body);

    const held = transport.holdNextResponse();
    const createP = logic.create();
    await held.reached;
    await logic.cleanup();

    const reopened = openNotesLogic(app);
    await reopened.initialize();
    expect(reopened.plugins.draft.state).toEqual({
      ...FIRST,
      isRestored: true,
    });

    held.release();
    await createP;

    expect(notes.state.notes).toMatchObject([FIRST]);
    expect(reopened.plugins.draft.state).toEqual({
      title: "",
      body: "",
      isRestored: false,
    });
    expect(frontend.browserStorage.getItem(newNoteDraftKey(app))).toEqual(null);
  });

  it("keeps a reopened create draft edited away and back to the submitted text", async () => {
    const app = await setupNotesTest();
    const { backend, frontend, logic, notes, transport } = app;
    logic.plugins.draft.setTitle(FIRST.title);
    logic.plugins.draft.setBody(FIRST.body);

    const held = transport.holdNextResponse();
    const createP = logic.create();
    await held.reached;
    await logic.cleanup();

    const reopened = openNotesLogic(app);
    await reopened.initialize();
    reopened.plugins.draft.setTitle(SECOND.title);
    reopened.plugins.draft.setTitle(FIRST.title);

    held.release();
    await createP;

    expect(notes.state.notes).toMatchObject([FIRST]);
    expect(await readNotes(backend.db)).toMatchObject([FIRST]);
    expect(reopened.plugins.draft.state).toEqual({
      ...FIRST,
      isRestored: true,
    });
    expect(frontend.browserStorage.getItem(newNoteDraftKey(app))).toEqual(
      JSON.stringify(FIRST),
    );
  });

  it("cancels a submitted create when the global notes plugin cleans up", async () => {
    const app = await setupNotesTest();
    const { backend, frontend, global, logic, transport } = app;
    logic.plugins.draft.setTitle(FIRST.title);
    logic.plugins.draft.setBody(FIRST.body);

    const held = transport.holdNextRequest();
    const createP = logic.create();
    await held.reached;

    await logic.cleanup();
    await global.cleanup();
    await createP;

    expect(await readNotes(backend.db)).toEqual([]);
    expect(frontend.browserStorage.getItem(newNoteDraftKey(app))).toEqual(
      JSON.stringify(FIRST),
    );
  });

  it("reconciles a saved edit, removes its submitted draft, and resolves the save error after page close", async () => {
    const { backend, draftKey, frontend, logic, noteId, notes, transport } =
      await setupEditTest();
    await notes.reader.ensureNotes();
    const resolved: string[] = [];
    onTestFinished(
      frontend.services.errorCapture.listen((event) => {
        if (event.type === "resolve") {
          resolved.push(event.key);
        }
      }),
    );
    logic.plugins.draft.setTitle(CHANGED.title);
    logic.plugins.draft.setBody(CHANGED.body);

    const held = transport.holdNextResponse();
    const saveP = logic.save();
    await held.reached;
    expect(await readNotes(backend.db)).toEqual([{ id: noteId, ...CHANGED }]);

    await logic.cleanup();
    held.release();
    await saveP;

    const timesAfter = await readNoteTimes(backend.db, noteId);
    expect(notes.state.notes).toMatchObject([{ id: noteId, ...CHANGED }]);
    expect(notes.state.notes?.[0]?.updatedAt).toEqual(
      timesAfter.updatedAt.toISOString(),
    );
    expect(notes.state.openedNotes[noteId]).toMatchObject({
      id: noteId,
      ...CHANGED,
    });
    expect(notes.state.openedNotes[noteId]?.updatedAt).toEqual(
      timesAfter.updatedAt.toISOString(),
    );
    expect(frontend.browserStorage.getItem(draftKey)).toEqual(null);
    expect(resolved).toContain("notes:save");
  });

  it("keeps a newer edit draft and does not mark a restarted edit page done", async () => {
    const { backend, draftKey, frontend, logic, noteId, notes, transport } =
      await setupEditTest();
    await notes.reader.ensureNotes();
    logic.plugins.draft.setTitle(CHANGED.title);
    logic.plugins.draft.setBody(CHANGED.body);

    const held = transport.holdNextResponse();
    const saveP = logic.save();
    await held.reached;

    await logic.cleanup();
    await logic.initialize();
    expect(logic.state.saveState).toEqual("pristine");
    expect(logic.state.isDone).toEqual(false);

    logic.plugins.draft.setTitle(NEWER.title);
    logic.plugins.draft.setBody(NEWER.body);
    held.release();
    await saveP;

    const timesAfter = await readNoteTimes(backend.db, noteId);
    expect(notes.state.notes).toMatchObject([{ id: noteId, ...CHANGED }]);
    expect(notes.state.notes?.[0]?.updatedAt).toEqual(
      timesAfter.updatedAt.toISOString(),
    );
    expect(await readNotes(backend.db)).toEqual([{ id: noteId, ...CHANGED }]);
    expect(logic.state.saveState).toEqual("pristine");
    expect(logic.state.isDone).toEqual(false);
    expect(logic.plugins.draft.state).toEqual({ ...NEWER, isRestored: true });
    expect(frontend.browserStorage.getItem(draftKey)).toEqual(
      JSON.stringify(NEWER),
    );
  });

  it("keeps form values and does not mark a restarted edit page done when unedited", async () => {
    const { draftKey, frontend, logic, notes, transport } =
      await setupEditTest();
    await notes.reader.ensureNotes();
    logic.plugins.draft.setTitle(CHANGED.title);
    logic.plugins.draft.setBody(CHANGED.body);

    const held = transport.holdNextResponse();
    const saveP = logic.save();
    await held.reached;

    await logic.cleanup();
    await logic.initialize();
    held.release();
    await saveP;

    expect(logic.state.saveState).toEqual("pristine");
    expect(logic.state.isDone).toEqual(false);
    expect(logic.plugins.draft.state).toEqual({ ...CHANGED, isRestored: true });
    expect(frontend.browserStorage.getItem(draftKey)).toEqual(null);
  });

  it("keeps a reopened edit draft edited away and back to the submitted text", async () => {
    const app = await setupEditTest();
    const { draftKey, frontend, logic, noteId, notes, transport } = app;
    await notes.reader.ensureNotes();
    logic.plugins.draft.setTitle(CHANGED.title);
    logic.plugins.draft.setBody(CHANGED.body);

    const held = transport.holdNextResponse();
    const saveP = logic.save();
    await held.reached;
    await logic.cleanup();

    const reopened = openEditLogic(app, noteId);
    await reopened.initialize();
    reopened.plugins.draft.setTitle(NEWER.title);
    reopened.plugins.draft.setTitle(CHANGED.title);

    held.release();
    await saveP;

    expect(reopened.state.isDone).toEqual(false);
    expect(reopened.plugins.draft.state).toEqual({
      ...CHANGED,
      isRestored: true,
    });
    expect(frontend.browserStorage.getItem(draftKey)).toEqual(
      JSON.stringify(CHANGED),
    );
  });

  it("keeps an active edit draft and stays open when edited away and back during save", async () => {
    const { draftKey, frontend, logic, transport } = await setupEditTest();
    logic.plugins.draft.setTitle(CHANGED.title);
    logic.plugins.draft.setBody(CHANGED.body);

    const held = transport.holdNextResponse();
    const saveP = logic.save();
    await held.reached;
    logic.plugins.draft.setTitle(NEWER.title);
    logic.plugins.draft.setTitle(CHANGED.title);

    held.release();
    await saveP;

    expect(logic.state.saveState).toEqual("success");
    expect(logic.state.isDone).toEqual(false);
    expect(logic.plugins.draft.state).toEqual({
      ...CHANGED,
      isRestored: false,
    });
    expect(frontend.browserStorage.getItem(draftKey)).toEqual(
      JSON.stringify(CHANGED),
    );
  });

  it("keeps note reads interruptible when an edit page closes", async () => {
    const { createBrowserTransport, logic, noteId, transport } =
      await setupEditTest();
    const other = createBrowserTransport();
    const response = await other.fetch(`http://app.test/api/notes/${noteId}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...SAVED, title: "Updated elsewhere" }),
    });
    expect(response.status).toBe(200);

    const held = transport.holdNextResponse();
    const loadP = logic.load();
    await held.reached;
    expect(logic.state.loadState).toEqual("running");

    await logic.cleanup();
    await loadP;

    expect(logic.plugins.draft.state).toEqual({ ...SAVED, isRestored: false });
    held.release();
  });
});
