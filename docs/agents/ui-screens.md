# Screens for the UI review

`pnpm run ui:screens` or `swamp workflow run ui-screens` captures fake browser
fixture data in ignored `client/.browser-test/screens/<name>/`. Never use real
data. Before captures, check animation names before motion stops. Options in
`scripts/ui-screens.ts` include `--route <pattern>` to select one route,
`--ref <commit>` for a temporary worktree at another commit and `--name <name>`
for the output folder. From `client/` run
`pnpm exec playwright test src/features/core/tests/browser/coss-css.spec.ts`.

## Review workflow

[UI design](../../.agents/core/development/ui-design.md) ends with a fresh
[reviewer](../../.agents/core/review/ui-review.md). Supply only the exact
request, base ref and changed route patterns. The reviewer reads the diff,
includes sibling routes and repeats `--route <pattern>` for each. Use
`--name current` and `--ref <base> --name base`. The temporary base worktree
needs `scripts/ui-screens.ts`. Report missing baseline states. Never edit base
commits.

## Before and after a fix

For a fix, take the "before" when the problem shows, before you change the
code. Add a screen state that reaches the problem, then run
`pnpm run ui:screens --before --route <pattern>`. The command adds the screens
to the before store of the branch, `.cache/ui-screens/<branch>/`, outside Git.
Each JSON in the store has `capture` with `kind: "before"`, the commit and
`changes` (the checkout had uncommitted changes).

`--ref <base>` uses a stored route in place of the same route at the base. It
runs the base worktree only for the routes that the store does not have, and
then stores them too with `kind: "base"`, so a second run does not build the
base again. On a detached HEAD there is no store, and the base gives each route. Each base
JSON has `before` with `origin` (`stored` or `captured now`) and the commit.
`olderBase: true` marks a stored screen that was taken on a branch that did
not have that base. A new base alone is no reason to take it again. Without
`--route`, the base runs for each route and the stored screens replace their
routes. `pnpm run ui:screens --prune` removes the stores of branches that are
gone or whose pull requests are merged or closed.

Inspect each PNG and JSON for scope, component use, consistency and visual
quality. The reviewer reports without edits. The author fixes or explains
findings and gets approval before document or skill changes.

## A screens file for each feature

Add every route with its capture in `screens/<feature>.screens.ts`. Reserve this
directory for captures. Only `client/playwright.screens.config.ts` runs them.
They make no assertions, and `pnpm run test:browser` skips them. The
`testing/black-box-tests` rule allows accessible locators. Import only `test`
from `core/tests/browser/browser-test.ts` and helpers from
`core/tests/browser/screens.ts`.

Use `seedThroughApi()` for realistic lists, long titles and empty fields. Pass
route patterns and addresses to `captureScreens()`. Give each extra picture a
`state`.

- In `steps` use `click`, `focus`, `fill` with `value`, `drag`, `pull` or
  `waitFor` for the opening part to reach a stable position. Visibility can occur during an
  entrance transition. Locate by `{ role, name }`, `{ label }` or exact text
  `{ name }`. Scope with `within: { role, name }`. Restrict `width` to `phone`
  or `desktop` for layout-specific steps.
- Drag between `from` and `to` centers in ten pointer steps. Capture a completed
  drop separately from a held indicator. Set `hold: true` for the indicator and
  omit it or use `false` for a drop. Only `waitFor` may follow a held drag or pull. Held
  captures use the viewport because full-page resizing can cancel dragging. The
  pointer releases after measurements even on failure. Other captures use full
  pages.

```ts
steps: [
  {
    action: "drag",
    from: { role: "button", name: "Move Reading list" },
    to: { role: "list", name: "Next column" },
    hold: true,
  },
  { action: "waitFor", label: "Drop here" },
];
```

- A drag moves the mouse, so it cannot reach a state that needs a finger. For
  a touch such as pull to refresh use `pull` with `from` and `distance`, the
  pixels that the finger moves down. Set `hold: true` for the indicator before
  the release. The touch is cancelled after the picture, so the page starts no
  action. For the load after a release omit `hold`, and give the list response
  `hold: true` with `responsesBeforeSteps: true`.
- For retained pages or data, capture leaving and returning, then retry with a
  5xx on return using `responsesBeforeSteps: true`. The first visit loads
  without the fake response.
- Use `offlineBeforeSteps` to disconnect after load and reconnect after capture.
  Isolate sign-out failure on the missing route. Use `responses` for session
  errors or invalid names triggering fallback. Open the phone sidebar to render
  the name.
- Capture login with both registration settings. On `/components` include
  skeleton, toast, Actions, Discard changes, single and stacked responsive
  dialogs, History, Invoice details and keyboard-focused help.
- Capture each new visible transient state, including pending saves, failures
  and rollback. Each optimistic save needs a 5xx with inline error, one toast
  and restored value, plus expected 4xx with field or form message and no toast.

## What each screen gives

Each state produces a PNG and JSON for 1280 and 390 px in both themes. The
desktop viewport is 1280 x 720. The browser draws at 0.75, so a desktop
picture is 960 px wide and a phone picture 293 px. Set `scale: 1` on a state
only when its subject needs every pixel: 1 px lines, near colours or small
text. Never take less than 0.75. Set `element` to a locator to take only that
element; its JSON then has `element` with its box, padding, gap, border,
radius, colours and font. Read these numbers; do not guess them from the PNG.
A surface that the phone layout does not show sets `desktopOnly` to the
reason. The coverage check then needs only the desktop pictures, and the
reason is the stated N/A for 390 px. Each result has `scale` and the PNG size
in `image`. Measure
content independently of portals. Opening menus, dialogs or tooltips must
preserve the root that supplies `column`, `blocks` and `gaps`. Without `main`,
set `contentRoot` explicitly, e.g. `#root`. Signed-in pages use
`.ui-app-content` to exclude the sidebar trigger. Measurements skip hidden
routes.

JSON includes visible `headings` with level, text, size, weight and position,
`main` and first multi-child `column` boxes, child `blocks` and vertical `gaps`,
counts by x-position of text and controls in `leftEdges` and whether the page
exceeds the viewport in `horizontalOverflow`.
