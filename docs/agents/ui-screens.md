# Screens for the UI review

`pnpm run ui:screens` or `swamp workflow run ui-screens` captures fake browser
fixture data in ignored `client/.browser-test/screens/<name>/`. Never use real
data. Before captures, check animation names before motion stops. Options in
`scripts/ui-screens.ts` include `--route <pattern>` to select one route,
`--ref <commit>` for a temporary worktree at another commit and `--name <name>`
for the output folder. From `client/` run
`pnpm exec playwright test src/features/core/tests/browser/coss-css.spec.ts`.

## Review workflow

[UI design](../../.agents/skills/ui-design/SKILL.md) ends with a fresh
[reviewer](../../.agents/skills/ui-review/SKILL.md). Supply only the exact
request, base ref and changed route patterns. The reviewer reads the diff,
includes sibling routes and repeats `--route <pattern>` for each. Use
`--name current` and `--ref <base> --name base`. The temporary base worktree
needs `scripts/ui-screens.ts`. Report missing baseline states. Never edit base
commits.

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

- In `steps` use `click`, `focus`, `fill` with `value`, `drag` or `waitFor` for
  the opening part to reach a stable position. Visibility can occur during an
  entrance transition. Locate by `{ role, name }`, `{ label }` or exact text
  `{ name }`. Scope with `within: { role, name }`. Restrict `width` to `phone`
  or `desktop` for layout-specific steps.
- Drag between `from` and `to` centers in ten pointer steps. Capture a completed
  drop separately from a held indicator. Set `hold: true` for the indicator and
  omit it or use `false` for a drop. Only `waitFor` may follow a held drag. Held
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

Each state produces a PNG and JSON for 1280 and 390 px in both themes. Measure
content independently of portals. Opening menus, dialogs or tooltips must
preserve the root that supplies `column`, `blocks` and `gaps`. Without `main`,
set `contentRoot` explicitly, e.g. `#root`. Signed-in pages use
`.ui-app-content` to exclude the sidebar trigger. Measurements skip hidden
routes.

JSON includes visible `headings` with level, text, size, weight and position,
`main` and first multi-child `column` boxes, child `blocks` and vertical `gaps`,
counts by x-position of text and controls in `leftEdges` and whether the page
exceeds the viewport in `horizontalOverflow`.
