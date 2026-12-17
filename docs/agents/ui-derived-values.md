# Derived values in UI Logic

A derived value is one cached result of a pure calculation on the state of one
or more sources. `derived` in `common/src/features/core/logic/derived.ts`
makes one. React reads it with `useLogicState`. A Logic method, a plugin, or a
test reads it with the same `read()` and `subscribe()`.

## Choose the place of a calculation

- **Calculation in render:** the component already has all inputs from props
  or from its hooks, the work is cheap, and no code outside the component needs
  the result. For example, `items.length === 0` from the state that
  `useGlobalPlugin` gave. React Compiler keeps the result until an input
  changes. Do not call a Logic method in render for this.
- **`this.select`:** the inputs are in the state of one Logic, and only React
  reads the result. [UI Logic in React](ui-logic.md) describes selectors.
- **`derived`:** the inputs come from more than one source, such as the Logic
  and a global reader, or a Logic and its plugin. Use it also when a Logic
  method or a test reads the result, or when components share expensive work.

Do not keep a copy of a derived result in `setState`. A copy can go stale, and
each write must then update two places.

## Define and read

Define the value once, as a field of the Logic. Field initializers run after
the constructor of `Logic`, so `this.deps` and `this.plugins` are ready.

```ts
readonly visibleItems = derived({
  sources: [this, this.deps.items],
  compute: (state, items) =>
    items.list.filter((item) => item.name.includes(state.query)),
});
```

```tsx
const visibleItems = useLogicState(logic.visibleItems);
```

```ts
const before = logic.visibleItems.read();
const unsubscribe = logic.visibleItems.subscribe(() => {
  showCount(logic.visibleItems.read().length);
});
```

- A source is a Logic, a LogicPlugin, a global reader, or another derived
  value. `compute` gets the state of each Logic, plugin, or reader, and the
  result of each derived value, in the order of `sources`.
- `compute` is synchronous and pure. It reads only its arguments. A value that
  it reads from elsewhere, such as `this.currentInputs`, does not calculate it
  again when it changes. For a value of the owner, put it in the state of the
  Logic in `onInputsChange`. For async work, use a task.
- Results compare by `Object.is`. Give `equals` when `compute` returns a new
  array or object for the same content. With `equals`, `read()` keeps the
  earlier result, so readers get the same object.
- Do not make a derived value in render or in a method that runs for each
  call. Each new one has its own cache and its own subscriptions.

## Cache and subscriptions

- `read()` compares the value of each source with the values of the last
  calculation, by `Object.is`. When all are the same, it returns the cached
  result. So a read is current before a subscription, after a change, and after
  the last subscriber leaves. All readers share one result.
- `setState` gives a Logic a new state object, so each change of a source
  calculates again. To calculate only when one field changes, give a derived
  value that returns that field as the source.
- The value subscribes to its sources at its first subscriber and stops at
  its last. A definition in a field subscribes to nothing. `useLogicState`
  subscribes after the commit, so an abandoned render leaves no listener.
- A listener runs only when the result changes. When one write reaches a value
  through two paths, such as a source that is also the source of an input,
  the listener runs one time.
- When `compute` throws, `read()` throws to its caller, and the subscribers get
  a call. The `setState` of the source does not get the error.
- A Logic cleanup removes the listeners from before it started, as
  [UI Logic in React](ui-logic.md) says. A derived value follows this rule. A
  subscriber that stays across a cleanup of a source gets no calls after the
  restart, until all subscribers leave and one subscribes again. The hooks
  unsubscribe when React hides an Activity or unmounts, so a component gets
  current values.

## Test

Test a derived value in the Logic test, without React: call `read()`, and
count the calls of a listener from `subscribe()`. Assert the result, a
subscriber call only for a changed result, and a current `read()` after the
last unsubscribe.

`stack/logic-render-reads` does not find a call such as
`logic.visibleItems.read()` in render. Read the value with `useLogicState`.
