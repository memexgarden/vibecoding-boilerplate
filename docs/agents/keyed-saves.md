# Saves of the items of a list

A page that shows a list, with actions on each item, runs those actions with
`KeyedSavesPlugin` from `client/src/features/core/logic/keyed-saves-plugin.ts`.
A click on one item does not wait for the save of another item, and no click is
lost while a save runs.

`executeTask` does not fit a list. It has one state for each task name, and it
ignores a second call while the first runs. So when the user deletes note A and
then note B at once, the delete of B is lost. To prevent that, each Delete
button must be disabled while one delete runs, and the user must wait.

## When to use which

- `executeTask`: forms, dialogs, undo, loads, and actions of the whole page.
  A second call that does nothing is correct there, because it stops a double
  submit.
- `KeyedSavesPlugin`: an action on one item of a list, such as edit, approve,
  or delete of one row or card. The key is the ID of the item.
- An action of the whole page that changes the items, such as Approve All:
  run `savePage` inside `executeTask`. The task keeps its error.

While a project keeps the notes example, it is the model. `NotesLogic.remove`
deletes a note with the plugin, and `notes-page.tsx` shows the state of each
row.

## How it works

- Give the Logic the plugin as `saves: () => new KeyedSavesPlugin()`, and call
  `this.plugins.saves.save(itemId, async () => { … })`.
- When no save of the key runs, the save starts in the call. Its optimistic
  change shows in the same frame as the click.
- Saves of different keys run at the same time.
- The saves of one key run in the order of the calls. So "edit, then approve"
  approves the edited values. Use one key for all the actions of an item, not
  one key for each action. Two actions of one item with different keys can
  reach the server in the wrong order.
- When a save fails, the saves of its key that wait for it do not run, because
  the user chose them after the failed one. `save` resolves `false` for both.
  It never rejects.
- `savePage` waits for each item save that runs or waits, and for the page save
  before it. Item saves that start later wait for it. When an item save that it
  waits for fails, `savePage` does not run its work and rejects, so Approve All
  does not approve the values from before a failed edit.
- Do not give the save the Logic's `signal`. A save that started must reach the
  server when the page closes.

## State

The plugin owns three fields. They replace the `<name>State`, `<name>Error`, and
`<name>FieldErrors` fields of `executeTask` for these actions. Do not add other
`busy` or `error` fields for them.

- `pendingByKey`: how many saves of each key run or wait. A key with none has
  no entry. Show a loading control while the entry exists.
- `errorsByKey`: the message of the last failed save of each key. A new save of
  the key removes it.
- `fieldErrorsByKey`: the messages of single fields that the backend refused,
  by key, as `executeTask` reads them.

Read the state with `useLogicState(logic.plugins.saves)`. Show the error at the
item. When a failure leaves no item to show it, as when the backend no longer
has the item, show the error above the list.

A cleanup does not stop a save. The plugin keeps the result of a save that ends
while the Logic is closed, and shows it when the Logic starts again.

## Errors and optimistic changes

The work of a save follows [optimistic UI](optimistic-ui.md): change the state
first, and correct only the changed item on failure. A save that waits for an
earlier save of its key shows its change when it starts, after the save before
it. Report a request failure as [error tracking](error-tracking.md) says, and
rethrow it so that the plugin keeps the error under the key.

## Tests

`keyed-saves-plugin.unit.test.ts` proves the order, the skips after a failure,
`savePage`, and the restart. A Logic that uses the plugin tests its own
outcome, such as a second delete while the first one runs, as
`notes-logic.test.ts` does.
