# UI Logic in React

UI Logic belongs to the component or provider that owns the UI state. Create it
through a React hook when that owner renders, initialize it after commit, and
clean it up when the owner unmounts. Do not create all UI Logic at app startup.
Keep constructors and plugin factories free of external effects because React
may discard a render. Use a state subscription to connect Logic to rendering;
React must not replace the Logic instance's state methods.

The owning hook is `useLogic({ LogicClass, deps })` in
`features/core/logic/use-logic.ts`. It returns `{ logic, state }`. Pass `deps`
as a plain object literal. The hook compares `deps` with the `deps` of the
instance by value:

- Plain objects are the same when they have the same keys and each value is
  the same. The order of the keys has no effect.
- Arrays are the same when they have the same length and each element is the
  same.
- Each other value, such as a Service, a function, or a `Date`, must be the
  same value.

A changed value or a new `LogicClass` creates a new Logic instance. The hook
then cleans up the old one. Product code does not use `useMemo`, and
`stack/no-component-state` stops it. React Compiler memoizes the components,
and a component that breaks the rules of React fails the build. The error
names the rule.

A new plain object or array with the same entries keeps the instance. Do not
put a function or a class instance that is new on each render in `deps`,
because the hook compares it by identity, and it creates a new instance on
each render. Give it through `initialInputs` or through a named Logic method.
The API client gives a new object each time you read a route, such as
`app.api.me`, so pass `app.api`.
In development, the hook logs a warning when one hook call creates its Logic
10 times in a row, less than a second apart. The `changedDeps` field of the
warning names the value that changed. Move that value out of `deps`.

A Logic can need a value of the render at construction, such as the first
value of a form field from a prop, when a change of that value must not create
a new instance. Give such values in `initialInputs`, not in `deps`:

```tsx
const { logic } = useLogic({
  LogicClass: ProfileFormLogic,
  deps: { services: app.services, userId },
  initialInputs: { name },
});
```

- The constructor receives `{ ...deps, initialInputs }`. Each instance gets the
  `deps` and the `initialInputs` of the render that creates it.
- A changed `initialInputs` value does not create a new instance.
- Send a later change of such a value to the Logic through a named method, in
  an effect after commit.

Other components observe an owned Logic and never initialize or clean it up.
`useLogicInstance(logic)` returns the whole state, so the component renders
again on each state change of that Logic. When a component needs only one
field of a Logic that other components change, use
`useLogicValue(logic, select)`. It renders again only when the selected value
changes. `select` must return a value that the state holds already, such as
`(state) => state.name`. A new object or array on each call breaks the snapshot
rule of React's `useSyncExternalStore`.

A component reads the state of a Logic only through these hooks, never from
the Logic during render. React Compiler keeps a value that a component computes
during render until one of its inputs is a new object. A Logic stays the same
object while its state changes, so `logic.state.x`, `const { state } = logic`,
or a call such as `logic.visibleItems()` can show an old value. Compute the
value with a plain function of the state that the hook returns, or keep the
value in the state. A handler or an effect can call Logic methods, because it
does not run during render. `stack/logic-render-reads` stops a read during
render. It has no types, so it finds a Logic by the name `logic`, a name that
ends in `Logic`, or a value that `useLogic`, `useLogicInstance`, or
`useLogicValue` gives or takes.

Keep the owner above any boundary that disconnects effects for long periods,
because a Logic cannot restart after cleanup.

A page behind the session gate reads the signed-in user with
`useSignedInUser()`, and passes what a Logic needs, such as the user's ID, in
`deps`. It reads the events of the session with
`useGlobalReader("auth").events`.

The owning hook needs the App provider above it. A failed initialization or
cleanup goes to the hook's `onError`, or to the logger when the owner passes
none.

## Global UI state

Some UI state must live as long as the app: the session, and the server data
that a user comes back to. `GlobalLogic` holds it. It is in
`features/core/ui/global-logic.ts`, and `GlobalLogicProvider` in `main.tsx`
owns it, above the router. It has no state of its own. It combines global
plugins, which are LogicPlugin classes in files named `*-global-plugin.ts`.
Each plugin has its own state and its own subscription.

### The plugin list

`features/core/ui/global-plugins.ts` lists the global plugins. It is a
composition root, so it may import the plugin of each feature. A new global
plugin needs one line there. `defineGlobalPlugins` does not compile when a
plugin has no `reader`, or when a plugin other than `auth` has no `reset()`.

### Hooks

- `useGlobalPlugin(name)` returns `{ logic, state }` of one plugin. The
  component renders again only when the state of that plugin changes. Use it
  to read global state in a component and to call the methods that change it.
- `useGlobalReader(name)` returns the reader of a plugin. Use it to build the
  `deps` of a local Logic. It does not make the component render again.
- `useResetGlobalData()` returns a function that forgets the global data. Only
  an error boundary uses it.

### Readers

A reader is a separate frozen object, made with `createReader` in
`features/core/logic/global-reader.ts`. It has the plugin's `state`,
`subscribe`, `events.listen`, and the load and write methods that the plugin
names. A local Logic gets only a reader in `deps`. It can read the state,
listen to events, ask for a load, and call a write method. It cannot reach any
other method of the plugin. A component changes global state through
`useGlobalPlugin`.

A local Logic changes global state only through the write methods of a reader.
A write method changes the state at once, sends the request, corrects the
state when the request fails, and throws the error. A create waits for the
response when the backend gives the ID. A write that a reset overtook changes
no state. The caller runs it in its
own task, so the task state and the error show at the place of the change. The
rules of [optimistic UI](optimistic-ui.md) apply. A Logic test passes
`global.plugins.<name>.reader`.

Lint stops a local Logic and a plugin that is not global from importing a
`*-global-plugin.ts` file. The feature's `types.ts` exports the type of the
reader, such as `NotesReader`.

### Reset

A global plugin that is not `auth` has `reset()`, which returns it to the state
of a new app. `GlobalLogic` calls `reset()` on each such plugin when the
signed-in user changes, so that no data of one user stays for the next.

`resetData()` does the same on demand. Both error boundaries call it in
`beforeReset`, and the boundary of the route outlet calls it also when the user
leaves a failed page. A retry or a later visit then does not render the same bad
cached data again.

### Server data in global plugins

A global data plugin follows these rules:

- It loads nothing in `onInitialize()`. A page calls `ensure…()` on the reader,
  such as `ensureNotes()`. Data that no page asks for is never fetched, and
  the app start sends no requests for it.
- The data field is `null` until the first load ends. A page shows the spinner
  only while the field is `null`. On a later visit the page shows the cached
  data at once, and the plugin reloads it in the background.
- A form that changes a record waits for a new load of that record before it
  starts, so that a save does not overwrite a change from another device. When
  the server answers that the record does not exist, the plugin removes it from
  state and calls `forget()` on its `CachedLoad`.
- `CachedLoad` in `features/core/logic/cached-load.ts` holds all cache and
  concurrency logic for one kind of data. `ensure(key)` starts a load and
  keeps the value that the state holds while the load runs. `invalidate()`
  reloads each key that was loaded, and a load that a write overtook fetches
  again before it stores, so an old response never replaces a new one.
  `reset()` forgets what was loaded and stops the fetch that runs. A plugin has
  one `CachedLoad` for each kind of data, such as a list, or a record that a
  page opens by ID.
- It reloads on writes. The API client sends `{ method, path }` on
  `apiWriteEvents` after each successful request that is not a GET, HEAD, or
  OPTIONS request. `apiWriteEvents` is an app-wide listen-only channel on the
  App, like `apiAccessEvents`. The plugin listens in `onInitialize()` and calls
  `invalidate()` for each write to its paths. The writes of every Logic then
  reach the cache, with no event from the Logic that wrote.

The global plugin of [the model feature](README.md#the-model-feature) is the
model. The page Logic classes of that feature keep only the form, the draft,
and the state of the write tasks, and get the reader in `deps`.

### Where server data lives

Server data that a screen loads lives in a global plugin of its feature. A
local Logic loads server data itself only when the data belongs to one short
task (such as an export or a preview), is too large to keep (such as PDF pages
or audio), or changes faster than a cache can follow (such as a live
transcript). The Logic then says which in a comment. Interaction state stays in
the local Logic: form fields, open flags, selections, and the state of write
tasks.

Interaction state stays in a local Logic for these reasons:

- Each visit starts with a fresh state. A form that the user left does not come
  back with old text.
- Each copy of a component has its own instance. Two open forms do not share
  fields.
- The Logic gets inputs from the render, such as a record ID or the first value
  of a field.
- Nothing loads at app start, and the Logic does not exist until its screen
  renders.
- The Logic cancels its work when the screen unmounts, through its `signal`.

## Error boundaries

A rendering error is a defect in a component. Two error boundaries keep it from
blanking the page. One is around the route outlet: it leaves the header usable
and clears on navigation. The other is around the whole app. Add a boundary
around another part of a page only when that part can fail by itself. The
root logs rendering errors. Boundaries report through UI Logic and
resolve them after recovery. Before a retry, each boundary forgets the global
data with `resetData()`, as [Reset](#reset) says.
