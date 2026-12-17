# Optimistic UI

A user action changes UI state at once. The business work runs after the state
change. Do not make the user wait for a request or background processing.

- Use `executeTask` to track async work and prevent duplicate submissions.
  Change state inside its callback, before the first request. For an action on
  one item of a list, use `KeyedSavesPlugin` in its place, so that a click on
  one item does not wait for another item. [Keyed saves](keyed-saves.md) has
  the rules.
- Keep optimistic state until a response requires a correction. Use values
  from the backend when it supplies an ID, revision, or normalized value. The
  change envelope of a write gives them to the global plugins, as
  [Server data in UI Logic](ui-server-data.md#writes-return-their-changes) says. Do not load again
  after a write.
- On failure, restore or correct only the affected state. Do not overwrite
  unrelated changes made while the request ran. After partial success, preserve
  work that the backend has completed.
- After state correction, report network failures and 5xx responses to the
  [error tracking capture service](error-tracking.md). Keep expected 4xx
  refusals at the field or form, without a capture.
- Show each failure to the user at the place of the change. Say what failed
  and how the user can try again. Do not leave rejected async work unhandled.
- Keep failed input when the user needs it to retry. A project can add durable
  pending work through its Storage. Do not retry a refused change without a
  correction.
- Test state and database rows before, during, and after success and failure.
  Hold a request to prove that state changes before the response.

## Task state

- Each task requires `<name>State: TaskState` and `<name>Error: string | null`.
  TypeScript checks both fields.
- `executeTask` sets `running` immediately, then `success` or `error`. Read
  errors from state. The task Promise resolves even on failure.
- Disable the control while the task runs. Duplicate calls do nothing.
- Use the task fields for loading and errors.
- A superseded task that returns normally succeeds. The action that
  cancelled it owns the resulting state.
- For forms, declare `<name>FieldErrors: TaskFieldErrors | null` to show
  backend errors at each field path. Show `<name>Error` only when no field
  has a message.

## Example

For a row deletion, save the row and its position, then remove it from UI
state. Send the delete request inside a save of `KeyedSavesPlugin`, with the
row's ID as the key. If the request fails, put that row back without replacing
the other rows, and show the error in the row. When the backend answers that
the row does not exist, the row is already gone, so keep it removed and show
the error above the list. If the delete succeeds but later cleanup fails, keep
the row removed and show the cleanup error.

Each action decides what it can correct. This is a pattern, not a required
helper. The Logic base class and `useLogic` do not change.

When the Logic reports its own request failure, pass
`{ init: { capture: false } }` in the request options. This prevents a second
toast and history row from the API client. Use the same operation key for
capture and resolution. Calls without this option keep automatic reporting.
Return this Effect from the task factory, after the optimistic state change.
The save of the notes example uses it.

```ts
const signal = this.signal;
return Effect.tapError(
  Effect.gen({ self: this }, function* () {
    yield* Effect.tryPromise({
      try: async (request) => {
        const response = await this.deps.api.notes[":noteId"].$put(
          { param: { noteId: encodeApiParam(noteId) }, json: changes },
          {
            init: {
              signal: AbortSignal.any([signal, request]),
              capture: false,
            },
          },
        );
        await requireApiSuccess(response);
      },
      catch: (error) => error,
    });
    yield* Effect.tryPromise({
      try: () => this.deps.services.errorCapture.resolve("notes:save"),
      catch: (error) => error,
    });
  }),
  (failure) => {
    // Restore only the state that this save changed.
    restoreChangedState();
    return !signal.aborted && isReportableApiFailure(failure)
      ? Effect.tryPromise({
          try: () =>
            this.deps.services.errorCapture.capture({
              level: "error",
              key: "notes:save",
              title: "The note could not be saved",
              message:
                failure instanceof Error ? failure.message : String(failure),
              source: "frontend",
            }),
          catch: (error) => error,
        })
      : Effect.void;
  },
);
```

Import `isReportableApiFailure` from `features/api/client/api-client`. It excludes
4xx responses and aborted requests. `Effect.tapError` keeps the failure, so
`executeTask` keeps the field or form error.

Keep failed input so the user can correct it or try the save again.
