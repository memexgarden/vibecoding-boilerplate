# The notes example

This feature, with the backend features `notes` and `activity`, is the model
for a new feature. The `remove-example` skill removes it, so the documents that
come from the template do not name its files. This file names them, and it
leaves with the example.

## What each file is a model of

| To see                                         | Read                                                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| A feature with its own table and pages         | `server/src/features/notes/`, `client/src/features/notes/`                                               |
| A global plugin for server data                | `client/src/features/notes/ui/notes-global-plugin.ts`                                                    |
| A LogicPlugin that two Logic classes share     | `client/src/features/notes/ui/note-draft-plugin.ts`                                                      |
| An action on each row of a list (keyed saves)  | `NotesLogic.remove`, `client/src/features/notes/ui/notes-page.tsx`                                       |
| A Logic that reacts to another Logic's event   | `client/src/features/auth/ui/auth-global-plugin.ts`, `client/src/features/notes/ui/note-draft-plugin.ts` |
| A frontend Storage class                       | `client/src/features/notes/storage/notes-draft-storage.ts`                                               |
| A write across two features in one transaction | `server/src/features/notes/logic/notes-logic.ts`                                                         |
| Queries limited to the signed-in user          | `server/src/features/notes/storage/notes-storage.ts`                                                     |
| The check of the pages in a real browser       | `client/src/features/core/tests/browser/example-pages.spec.ts`                                           |

## The global plugin

`NotesGlobalPlugin` holds the user's notes for the life of the app, and is
the model for server data that a user comes back to. It is listed in
`client/src/features/core/ui/global-plugins.ts`.
[UI Logic in React](../../../../docs/agents/ui-logic.md#global-ui-state) has
the rules.

- `notes` is `null` until the first load. The notes page shows the spinner
  only while it is `null`. A later visit shows the cached list at once. While
  a page holds the list, the plugin does not load it again, because the
  changes of the writes keep it current. A list that no page holds loads
  again in the background at the next visit.
- The plugin loads nothing in `onInitialize()`. A page calls `ensureNotes()`
  or `ensureNote(id)` on the reader. Two `CachedLoad` objects hold the list and
  the notes that a page opens by ID.
- Each write has a Promise method and a lazy Effect method. Use
  `removeNoteEffect`, `saveNoteEffect` and `createNoteEffect` inside tasks.
  The Promise methods start the same work for callers that await it.
  `removeNote(noteId)` removes the note
  from the list at once, sends the DELETE request, and puts the note back
  before the note that came after it when the request fails, unless the backend answers that the
  note does not exist. `saveNote(noteId, { title, body })` shows the new text
  at once, and puts the saved version back when the request fails.
  `createNote({ title, body })` sends the POST request, because the backend
  gives the ID. The caller handles write failures.
- Each write route of `/api/notes` returns a change envelope. The plugin
  merges the `notes` changes from `apiChangeEvents`, so the new note shows at
  the top of the list with no reload, and no write starts a load.
- `NotesLogic` and `NoteEditLogic` keep only the form, the draft, and the
  state of the write tasks. `NotesLogic` deletes with `KeyedSavesPlugin`, so a
  delete of one note does not wait for another, and `notes-logic.test.ts`
  tests a second delete while the first one runs. They get the reader, typed as `NotesReader` from
  `types.ts`, in `deps`, and never import the plugin.
- [`notes-global-plugin.test.ts`](ui/notes-global-plugin.test.ts) tests the
  plugin. [`notes-logic.test.ts`](ui/notes-logic.test.ts) has a test that a
  second visit has the notes before its first `await`.

## The model tests

[`notes-logic.test.ts`](ui/notes-logic.test.ts) is the model for an integration
test. Copy its shape. Its test "should afford creating a note from the draft,
and empty the draft" is the model for a success case. The tests of `create`
after it are the model for failure cases. The file also shows how to seed rows
through the API.

[`note-edit-logic.test.ts`](ui/note-edit-logic.test.ts) shows a Logic whose
`deps` name a record: its `setupTest` seeds the record in an async
`createLogic`.

[`note-draft-plugin.test.ts`](ui/note-draft-plugin.test.ts) shows the test file
of a LogicPlugin, and a test of what a Logic does when the user signs out.

## Choices in this example

- **The `activity` feature shows a write across two features.** Each change to
  a note and its activity record are one transaction in `NotesLogic`.
- **The example keeps unsaved text in `localStorage`.** `NoteDraftPlugin` holds
  the fields of a note form, and the create form and the edit form each own an
  instance. Each user and each form has a separate entry, so one user does not
  get another user's draft on a shared browser.
- **Sign-out removes that text, and a session that expires does not.**
  `AuthGlobalPlugin` sends a `signedOut` event, and the `NoteDraftPlugin` of the open
  page removes each draft of that user. A user who signs out on a shared
  browser then leaves no text there. A session that the backend ends sends no
  event, so the text is there after the next sign-in. This is also the example
  of one Logic that reacts to another through an event. Only a mounted note
  form hears the event: the form of the open page, or of a page that
  `KeepAliveOutlet` keeps hidden. A sign-out from a page with no mounted note
  form, such as "Page not found" before a visit to the notes, keeps the
  drafts. A project with other pages must listen in a Logic that lives as long
  as the session.
