# Effect operations

[Code architecture](code-architecture.md#effect-for-async-work) says when an
async operation uses Effect. This document shows how to write one. The notes
example uses each form. These tests prove the parts that each project keeps:

- `execute-task-effect.unit.test.ts` in `client/src/features/core/logic/`:
  tasks with Effect factories, failures and interruption.
- `cached-load-compat.unit.test.ts` in the same folder: `CachedLoad` with
  `runEffect`, and with `run` for old callers.

## Operations

An internal operation returns a lazy `Effect.Effect<A, E>`. Compose the steps
with `Effect.gen` and `yield*`. Give an expected failure a typed error, and
keep the defect reports and the interruption that the code had before.

```ts
private saveEffect(content: NoteContent): Effect.Effect<void, unknown> {
  return Effect.gen({ self: this }, function* () {
    yield* this.deps.notes.saveNoteEffect(this.deps.noteId, content);
    this.setState({ isDone: true });
  });
}
```

Wrap each Promise dependency where the operation calls it:

- One request or SDK call goes in `Effect.tryPromise`. Pass its `signal` to
  the transport, and combine the signal with any timeout. When the SDK cannot
  stop, discard its late result.
- A call whose failure is a defect goes in `Effect.promise`, as the queries
  of a Storage class do.
- Do not write the workflow as one `async` function and wrap it at the end.
  Each `await` of that function is a step that Effect cannot see.

## UI Logic

UI actions and `executeTask` stay awaitable. Give a task or a keyed save a
lazy factory:

```ts
save(content: NoteContent): Promise<void> {
  return this.executeTask("save", () => this.saveEffect(content));
}

remove(noteId: string): Promise<boolean> {
  return this.plugins.saves.save(noteId, () =>
    Effect.gen({ self: this }, function* () {
      yield* this.deps.notes.removeNoteEffect(noteId);
    }),
  );
}
```

`executeTask` and the save run the Effect, so the Logic runs none itself.
When an Effect fails, the task keeps the error. To report a failure and keep
it, use `Effect.tapError`, as [optimistic UI](optimistic-ui.md#example) shows.

A new or changed `CachedLoad` uses `runEffect`, and its `fetch` returns an
Effect. `run` is for callers that are not changed yet. An owner that restarts
passes `signal: () => this.signal`:

```ts
private readonly notesLoad = new CachedLoad<void, Note[]>({
  signal: () => this.signal,
  runEffect: (work) => this.executeTask("loadNotes", work),
  fetch: () => this.fetchNotes(),
  store: (_key, notes) => this.setState({ notes }),
});
```

Keep what an operation shares with others: the shared reads of `CachedLoad`,
the latest-request order of `LatestRequest`, and the writes that the user
submitted before a cleanup.

## Backend

Backend Logic, Services and Storage return Effects. A handler runs one with
`runHandlerEffect(work, context.req.raw)` from
`server/src/features/core/handlers/handler-effect.ts`. It ends a read when the
client disconnects, as [Backend handlers](code-architecture.md#backend-handlers)
says. Keep the transaction callback Promise-based, and wrap the whole
transaction, as [Database](database.md#cancellation) says. A cancelled wait
does not cancel the driver operation.

## Boundaries

Run an Effect once, at a boundary: `executeTask`, a keyed save,
`runHandlerEffect`, a script or a test. Keep a Promise where a caller needs
it: a framework callback, an event listener, an SDK, a stream or a public
contract. The lint rule `stack/no-effect-runner` keeps runners out of HTTP
handlers and backend Logic.

## The check

`pnpm run check:effect` compares the branch with a base. In CI, the base is
the base of the pull request. Locally, it is the merge base with the default
branch, or the commit that `--base <ref>` names. The check reads the staged,
the unstaged and the new files. In CI, a missing base fails the check. In a
project, the check skips the files that the template owns, because the CI of
the template checks them.

The check reads the TypeScript files in `<workspace>/src/`. A project that
keeps Logic code in other folders lists them in `effectSourceRoots` of
`lint.project.json`, as folder paths from the repository root:

```json
{
  "effectSourceRoots": [
    "client/touchpoints/web",
    "client/touchpoints/mobile/src"
  ]
}
```

The check then also reads the TypeScript files in those folders, except tests
and type declarations. A listed folder that does not exist stops lint and the
check. Without the key, the check reads only `<workspace>/src/`.

The check fails on a new or changed inline async factory:

- an async function given to `this.executeTask`;
- an async function given to `save` or `savePage` of a `KeyedSavesPlugin`
  that the Logic creates in its `plugins`;
- a `CachedLoad` with `run`.

An operation that the branch does not change passes. So do moves and changes
to comments, layout and types. Review checks the other cases, such as a
helper function that returns a Promise.

When a call must keep its async function, give the reason and the follow-up
issue above it:

```ts
// oxlint-disable-next-line stack/effect-factory -- The SDK returns only a Promise. Follow-up: #123.
```

A mechanical rename inside an old async factory also needs this comment,
because the check sees the changed syntax.
