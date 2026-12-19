# The notes example

Use Notes and Activity as models for new features. Keep file references here
because `remove-example` removes this guide with the example.

## What each file is a model of

| Pattern                                    | Example                                                                           |
| ------------------------------------------ | --------------------------------------------------------------------------------- |
| Feature tables and pages                   | [Server](../../../../server/src/features/notes/) and [client](ui/)                |
| Shared server data                         | [NotesGlobalPlugin](ui/notes-global-plugin.ts)                                    |
| Plugin shared by two Logic classes         | [NoteDraftPlugin](ui/note-draft-plugin.ts)                                        |
| Keyed row actions                          | [NotesLogic.remove](ui/notes-logic.ts) and [Notes page](ui/notes-page.tsx)        |
| One Logic reacts to another through events | [Auth](../auth/ui/auth-global-plugin.ts) and [drafts](ui/note-draft-plugin.ts)    |
| Frontend Storage                           | [Draft storage](storage/notes-draft-storage.ts)                                   |
| One transaction for notes and activity     | [Backend Logic](../../../../server/src/features/notes/logic/notes-logic.ts)       |
| Queries scoped to the signed-in user       | [Backend Storage](../../../../server/src/features/notes/storage/notes-storage.ts) |
| Browser checks                             | [Example pages](../core/tests/browser/example-pages.spec.ts)                      |

## The global plugin

[`NotesGlobalPlugin`](ui/notes-global-plugin.ts) registers in
[global plugins](../core/ui/global-plugins.ts). Follow
[global state rules](../../../../docs/agents/ui-logic.md#global-ui-state).

`NotesLogic` and `NoteEditLogic` inject `NotesReader` from `types.ts` and own
only forms, drafts and task state. Import only the reader type.
`NotesGlobalPlugin` keeps server data for the app lifetime and fetches nothing
in `onInitialize()`. Pages trigger separate `CachedLoad` instances with
`ensureNotes()` or `ensureNote(id)`. Show loading for `null`. Render cached
lists immediately. Write changes keep held lists current. Refresh previously
unheld lists in the background.

Use lazy methods in tasks. `NotesLogic` uses `KeyedSavesPlugin` so deletions of
different notes can overlap. Awaitable Promise methods start the same work.
Callers handle failures.

- `removeNoteEffect` removes immediately. On failure restore before the former
  successor unless the server reports that the note does not exist.
- `saveNoteEffect` shows edits immediately and restores saved text on failure.
- `createNoteEffect` waits for the server ID.

Each `/api/notes` write returns a change envelope. The plugin merges changes
from `apiChangeEvents` without reloading. New notes appear first.

## The model tests

- [Notes Logic](ui/notes-logic.test.ts) shows API seeding, successful creation
  and draft clearing, failure cases, concurrent keyed deletions and cached data
  before the first await on return.
- [Edit Logic](ui/note-edit-logic.test.ts) seeds a record in async `createLogic`
  during `setupTest` for ID-dependent Logic.
- See [global plugin tests](ui/notes-global-plugin.test.ts) and
  [draft plugin tests](ui/note-draft-plugin.test.ts) for plugin behavior and
  sign-out.

## Choices in this example

Each note change and its activity record share a transaction in backend
`NotesLogic`. Each create or edit form owns a
[draft plugin](ui/note-draft-plugin.ts). Separate `localStorage` keys isolate
users and forms. Explicit sign-out emits `signedOut` from
[auth](../auth/ui/auth-global-plugin.ts). Mounted forms, including hidden
retained routes, clear that user's drafts. Session expiry emits nothing,
preserving drafts for the next sign-in.

Sign-out without a mounted form also leaves drafts behind. Projects with other
pages need a listener that lasts the entire session.
