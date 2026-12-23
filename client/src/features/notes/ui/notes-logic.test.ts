import { describe, expect, it, onTestFinished } from "vitest";
import { NotesLogic } from "./notes-logic.js";
import {
  setupLogicTest,
  type FullApplication,
  type LogicTestParams,
  type TestDatabase,
} from "../../core/tests/full-application.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(params, async (app) => {
    // The plugin listens to the API's write events only after it starts. In
    // the app, the global Logic starts it.
    await app.global.plugins.notes.initialize();
    return new NotesLogic({
      ...app.frontend,
      userId: app.owner.id,
      authEvents: app.global.plugins.auth.reader.events,
      notes: app.global.plugins.notes.reader,
    });
  }).then((test) => ({ ...test, notes: test.global.plugins.notes }));
}

function readNotes(db: TestDatabase) {
  return db
    .selectFrom("note")
    .select(["id", "userId", "title", "body"])
    .orderBy("createdAt")
    .execute();
}

function readActivity(db: TestDatabase) {
  return db
    .selectFrom("activity")
    .select(["userId", "action", "subjectId"])
    .orderBy("createdAt")
    .execute();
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

function newNoteDraftKey({ owner }: Pick<FullApplication, "owner">) {
  return `notes.draft.${owner.id}.new`;
}

const FIRST = { title: "First", body: "The first note" };
const SECOND = { title: "Second", body: "The second note" };

describe("NotesLogic tests", () => {
  it("should load the user's notes, the most recently changed one first", async () => {
    const app = await setupTest({ skipInitialization: true });
    const { logic, notes } = app;
    const first = await seedNote(app, FIRST);
    const second = await seedNote(app, SECOND);

    expect(notes.state.loadNotesState).toEqual("pristine");
    expect(notes.state.loadNotesError).toEqual(null);
    expect(notes.state.notes).toEqual(null);

    await logic.initialize();

    expect(notes.state.loadNotesState).toEqual("success");
    expect(notes.state.loadNotesError).toEqual(null);
    expect(notes.state.notes).toEqual([second, first]);

    // The page holds the list, so the list is fresh and loads nothing.
    const loadP = notes.reader.ensureNotes();
    expect(notes.state.loadNotesState).toEqual("success");
    await loadP;
    expect(notes.state.notes).toEqual([second, first]);
  });

  it("should have the notes in state at once when a second page opens", async () => {
    const app = await setupTest({ skipInitialization: true });
    const { global, logic, notes, owner, transport } = app;
    const first = await seedNote(app, FIRST);
    await logic.initialize();
    // The first page closed, so its list is stale.
    await logic.cleanup();

    const secondVisit = new NotesLogic({
      ...app.frontend,
      userId: owner.id,
      authEvents: global.plugins.auth.reader.events,
      notes: notes.reader,
    });
    onTestFinished(() => secondVisit.cleanup());
    const held = transport.holdNextRequest();
    const initializeP = secondVisit.initialize();

    // Before the first await of the second visit, the list is there.
    expect(notes.state.notes).toEqual([first]);
    await held.reached;
    expect(notes.state.loadNotesState).toEqual("running");
    expect(notes.state.notes).toEqual([first]);
    held.release();
    await initializeP;
    expect(notes.state.loadNotesState).toEqual("success");
  });

  it("should set the error state when the connection fails, then load on the next attempt", async () => {
    const app = await setupTest({ skipInitialization: true });
    const { logic, notes, transport } = app;
    const first = await seedNote(app, FIRST);
    transport.goOffline();

    await logic.initialize();

    expect(notes.state.loadNotesState).toEqual("error");
    expect(notes.state.loadNotesError).toEqual(
      "No connection. Check your internet connection and try again.",
    );
    expect(notes.state.notes).toEqual(null);

    transport.goOnline();
    const loadP = notes.reader.ensureNotes();
    expect(notes.state.loadNotesState).toEqual("running");
    expect(notes.state.loadNotesError).toEqual(null);
    await loadP;

    expect(notes.state.loadNotesState).toEqual("success");
    expect(notes.state.notes).toEqual([first]);
  });

  it("should set the error state when nobody is signed in", async () => {
    const { notes } = await setupTest({ authenticated: false });

    expect(notes.state.loadNotesState).toEqual("error");
    expect(notes.state.loadNotesError).toEqual("Sign in to continue");
    expect(notes.state.notes).toEqual(null);
  });

  it("should set the error state when a gateway answers in place of the backend", async () => {
    const app = await setupTest({ skipInitialization: true });
    const { logic, notes, transport } = app;
    await seedNote(app, FIRST);
    transport.failNextRequestAtGateway(503);

    expect(notes.state.loadNotesState).toEqual("pristine");

    await logic.initialize();

    // The gateway's answer is plain text, so the message names the status.
    expect(notes.state.loadNotesState).toEqual("error");
    expect(notes.state.loadNotesError).toEqual(
      "Request failed with status 503",
    );
    expect(notes.state.notes).toEqual(null);
  });

  it("should not load a note that belongs to another user, and should not delete it", async () => {
    const { backend, logic, notes } = await setupTest();
    // No route lets a second user sign in, so the trusted setup operation and
    // a direct row create this condition.
    const other = await backend.services.auth.createAccount({
      email: "other@example.test",
      name: "Other",
      password: "another-test-password",
    });
    const foreign = await backend.db
      .insertInto("note")
      .values({ userId: other.id, title: "Private", body: "Not yours" })
      .returning("id")
      .executeTakeFirstOrThrow();

    await notes.reader.ensureNotes();
    expect(notes.state.loadNotesState).toEqual("success");
    expect(notes.state.notes).toEqual([]);

    const removeP = logic.remove(foreign.id);
    expect(logic.plugins.saves.state.pendingByKey).toEqual({ [foreign.id]: 1 });
    expect(await removeP).toBe(false);

    expect(logic.plugins.saves.state.errorsByKey).toEqual({
      [foreign.id]: "This note does not exist",
    });
    expect(await readNotes(backend.db)).toEqual([
      { id: foreign.id, userId: other.id, title: "Private", body: "Not yours" },
    ]);
    expect(await readActivity(backend.db)).toEqual([]);
  });

  it("should afford creating a note from the draft, and empty the draft", async () => {
    const app = await setupTest();
    const { backend, frontend, logic, notes, owner, transport } = app;
    const { draft } = logic.plugins;
    draft.setTitle(FIRST.title);
    draft.setBody(FIRST.body);

    expect(logic.state.createState).toEqual("pristine");
    expect(logic.state.createError).toEqual(null);
    expect(logic.state.createFieldErrors).toEqual(null);
    expect(notes.state.notes).toEqual([]);
    expect(await readNotes(backend.db)).toEqual([]);
    expect(await readActivity(backend.db)).toEqual([]);
    expect(frontend.browserStorage.getItem(newNoteDraftKey(app))).toEqual(
      JSON.stringify(FIRST),
    );

    const held = transport.holdNextRequest();
    const createP = logic.create();
    await held.reached;
    expect(logic.state.createState).toEqual("running");
    expect(notes.state.notes).toEqual([]);
    expect(await readNotes(backend.db)).toEqual([]);
    expect(await readActivity(backend.db)).toEqual([]);
    held.release();
    await createP;

    expect(logic.state.createState).toEqual("success");
    // The response's changes put the note in the list, with no reload.
    expect(notes.state.loadNotesState).toEqual("success");
    expect(notes.state.notes).toMatchObject([FIRST]);
    expect(logic.state.createError).toEqual(null);
    expect(notes.state.notes).toMatchObject([FIRST]);
    expect(draft.state).toEqual({ title: "", body: "", isRestored: false });
    expect(frontend.browserStorage.getItem(newNoteDraftKey(app))).toEqual(null);
    expect(await readNotes(backend.db)).toEqual([
      { id: notes.state.notes?.[0]?.id, userId: owner.id, ...FIRST },
    ]);
    expect(await readActivity(backend.db)).toEqual([
      {
        userId: owner.id,
        action: "note.created",
        subjectId: notes.state.notes?.[0]?.id,
      },
    ]);
    await notes.reader.ensureNotes();
    expect(notes.state.notes).toMatchObject([FIRST]);
  });

  it("should store neither the note nor its activity record when one of the two writes fails", async () => {
    const { backend, logic, notes } = await setupTest();
    // Without its table, the activity write fails after the note write.
    await backend.db.schema.dropTable("activity").execute();
    logic.plugins.draft.setTitle(FIRST.title);
    logic.plugins.draft.setBody(FIRST.body);

    expect(logic.state.createState).toEqual("pristine");
    expect(await readNotes(backend.db)).toEqual([]);

    const createP = logic.create();
    expect(logic.state.createState).toEqual("running");
    await createP;

    expect(logic.state.createState).toEqual("error");
    expect(logic.state.createError).toEqual("Internal server error");
    expect(notes.state.notes).toEqual([]);
    expect(await readNotes(backend.db)).toEqual([]);
  });

  it("should set the error state and store nothing when the new title is empty", async () => {
    const app = await setupTest();
    const { backend, frontend, logic, notes } = app;
    const { draft } = logic.plugins;
    draft.setTitle("   ");
    draft.setBody(FIRST.body);

    expect(logic.state.createState).toEqual("pristine");
    expect(await readNotes(backend.db)).toEqual([]);

    const createP = logic.create();
    expect(logic.state.createState).toEqual("running");
    await createP;

    expect(logic.state.createState).toEqual("error");
    expect(logic.state.createError).toEqual("The request is invalid");
    expect(logic.state.createFieldErrors).toEqual({ title: "Enter a title" });
    expect(notes.state.notes).toEqual([]);
    // The draft keeps what the user typed.
    expect(draft.state).toMatchObject({ title: "   ", body: FIRST.body });
    expect(frontend.browserStorage.getItem(newNoteDraftKey(app))).toEqual(
      JSON.stringify({ title: "   ", body: FIRST.body }),
    );
    expect(await readNotes(backend.db)).toEqual([]);
  });

  it("should set the error state and store nothing when the session has expired", async () => {
    const { backend, logic, notes } = await setupTest();
    await backend.db
      .updateTable("session")
      .set({ expiresAt: new Date(0) })
      .execute();
    logic.plugins.draft.setTitle(FIRST.title);

    expect(logic.state.createState).toEqual("pristine");

    const createP = logic.create();
    expect(logic.state.createState).toEqual("running");
    await createP;

    expect(logic.state.createState).toEqual("error");
    expect(logic.state.createError).toEqual("Sign in to continue");
    expect(notes.state.notes).toEqual([]);
    expect(await readNotes(backend.db)).toEqual([]);
  });

  it("should set the error state and keep the draft when the connection fails, then create the note on the next attempt", async () => {
    const app = await setupTest();
    const { backend, frontend, logic, notes, transport } = app;
    const { draft } = logic.plugins;
    draft.setTitle(FIRST.title);
    draft.setBody(FIRST.body);
    transport.goOffline();

    expect(logic.state.createState).toEqual("pristine");

    const failedP = logic.create();
    expect(logic.state.createState).toEqual("running");
    await failedP;

    expect(logic.state.createState).toEqual("error");
    expect(logic.state.createError).toEqual(
      "No connection. Check your internet connection and try again.",
    );
    expect(logic.state.createFieldErrors).toEqual(null);
    expect(notes.state.notes).toEqual([]);
    expect(draft.state).toMatchObject(FIRST);
    expect(frontend.browserStorage.getItem(newNoteDraftKey(app))).toEqual(
      JSON.stringify(FIRST),
    );
    expect(await readNotes(backend.db)).toEqual([]);

    transport.goOnline();
    const retriedP = logic.create();
    expect(logic.state.createState).toEqual("running");
    expect(logic.state.createError).toEqual(null);
    await retriedP;

    expect(logic.state.createState).toEqual("success");
    expect(notes.state.notes).toMatchObject([FIRST]);
    expect(frontend.browserStorage.getItem(newNoteDraftKey(app))).toEqual(null);
    expect(await readNotes(backend.db)).toMatchObject([FIRST]);
  });

  it("should create one note when create is called again while it runs", async () => {
    const { backend, logic, notes, transport } = await setupTest();
    logic.plugins.draft.setTitle(FIRST.title);
    logic.plugins.draft.setBody(FIRST.body);
    const held = transport.holdNextRequest();

    const firstP = logic.create();
    const secondP = logic.create();
    await held.reached;
    expect(logic.state.createState).toEqual("running");
    expect(await readNotes(backend.db)).toEqual([]);

    held.release();
    await Promise.all([firstP, secondP]);

    expect(logic.state.createState).toEqual("success");
    expect(notes.state.notes).toMatchObject([FIRST]);
    expect(await readNotes(backend.db)).toMatchObject([FIRST]);
  });

  it("should afford deleting a note, and forget the unsaved changes to it", async () => {
    const app = await setupTest({ skipInitialization: true });
    const { backend, frontend, logic, notes, owner, transport } = app;
    const first = await seedNote(app, FIRST);
    const second = await seedNote(app, SECOND);
    await logic.initialize();
    // The edit page stored unsaved changes to the first note.
    const editDraftKey = `notes.draft.${owner.id}.${first.id}`;
    frontend.browserStorage.setItem(
      editDraftKey,
      JSON.stringify({ title: "Unsaved", body: "Unsaved" }),
    );

    expect(notes.state.notes).toEqual([second, first]);

    const held = transport.holdNextRequest();
    const removeP = logic.remove(first.id);
    await held.reached;
    // The list drops the note before the backend has the request.
    expect(logic.plugins.saves.state.pendingByKey).toEqual({ [first.id]: 1 });
    expect(notes.state.notes).toEqual([second]);
    expect(await readNotes(backend.db)).toHaveLength(2);
    held.release();
    expect(await removeP).toBe(true);

    expect(logic.plugins.saves.state.pendingByKey).toEqual({});
    expect(logic.plugins.saves.state.errorsByKey).toEqual({});
    expect(notes.state.notes).toEqual([second]);
    expect(frontend.browserStorage.getItem(editDraftKey)).toEqual(null);
    expect(await readNotes(backend.db)).toEqual([
      { id: second.id, userId: owner.id, ...SECOND },
    ]);
    expect(await readActivity(backend.db)).toEqual([
      { userId: owner.id, action: "note.created", subjectId: first.id },
      { userId: owner.id, action: "note.created", subjectId: second.id },
      { userId: owner.id, action: "note.deleted", subjectId: first.id },
    ]);
  });

  it("reports a draft listener defect once after the delete succeeds", async () => {
    const app = await setupTest({ skipInitialization: true });
    const { backend, frontend, logic, owner } = app;
    const note = await seedNote(app, FIRST);
    await logic.initialize();
    const draft = { userId: owner.id, noteId: note.id };
    frontend.storage.notesDrafts.write(draft, FIRST);
    const defect = new Error("Internal listener detail");
    onTestFinished(
      frontend.storage.notesDrafts.onChange(draft, () => {
        throw defect;
      }),
    );

    expect(await logic.remove(note.id)).toBe(false);
    expect(await readNotes(backend.db)).toEqual([]);
    expect(logic.plugins.saves.state.errorsByKey[note.id]).toBe(
      "An unexpected error occurred",
    );
    const reports = frontend.services.logger.entries.filter(
      (entry) => entry.level === "error",
    );
    expect(reports).toHaveLength(1);
    expect(reports[0]?.fields?.error).toBe(defect);
  });

  it("should delete a second note while the delete of the first runs", async () => {
    const app = await setupTest({ skipInitialization: true });
    const { backend, logic, notes, owner, transport } = app;
    const first = await seedNote(app, FIRST);
    const second = await seedNote(app, SECOND);
    await logic.initialize();

    const held = transport.holdNextRequest();
    const firstP = logic.remove(first.id);
    await held.reached;
    const secondP = logic.remove(second.id);
    expect(notes.state.notes).toEqual([]);
    expect(await secondP).toBe(true);
    held.release();
    expect(await firstP).toBe(true);

    expect(await readNotes(backend.db)).toEqual([]);
    expect(await readActivity(backend.db)).toContainEqual({
      userId: owner.id,
      action: "note.deleted",
      subjectId: second.id,
    });
  });

  it("should set the error state and keep the note when the connection fails", async () => {
    const app = await setupTest({ skipInitialization: true });
    const { backend, logic, notes, owner, transport } = app;
    const first = await seedNote(app, FIRST);
    await logic.initialize();
    transport.goOffline();

    const removeP = logic.remove(first.id);
    expect(await removeP).toBe(false);

    expect(logic.plugins.saves.state.errorsByKey).toEqual({
      [first.id]:
        "No connection. Check your internet connection and try again.",
    });
    expect(notes.state.notes).toEqual([first]);
    expect(await readNotes(backend.db)).toEqual([
      { id: first.id, userId: owner.id, ...FIRST },
    ]);
  });

  it("should keep the note removed and set the error state when the backend no longer has it", async () => {
    const app = await setupTest({ skipInitialization: true });
    const { backend, logic, notes, transport } = app;
    const first = await seedNote(app, FIRST);
    const second = await seedNote(app, SECOND);
    const third = await seedNote(app, { title: "Third", body: "The third" });
    await logic.initialize();
    await backend.db.deleteFrom("note").where("id", "=", second.id).execute();

    expect(notes.state.notes).toEqual([third, second, first]);

    const held = transport.holdNextRequest();
    const removeP = logic.remove(second.id);
    await held.reached;
    expect(notes.state.notes).toEqual([third, first]);
    held.release();
    expect(await removeP).toBe(false);

    expect(logic.plugins.saves.state.errorsByKey).toEqual({
      [second.id]: "This note does not exist",
    });
    expect(notes.state.notes).toEqual([third, first]);
  });
});
