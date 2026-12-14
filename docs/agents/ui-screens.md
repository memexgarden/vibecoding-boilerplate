# Screens for the UI review

The `ui-review` skill compares pages from their screenshots and measurements.
`pnpm run ui:screens` takes them on the browser test fixture, so each picture
shows only fake rows, never a real database. Its options are in
`scripts/ui-screens.ts`:

- `--route <pattern>` takes only that route, such as `/notes/:noteId`.
- `--ref <commit>` takes the screens of another commit, such as a baseline,
  in a temporary worktree. That commit must have the script.
- `--name <name>` names the output folder.

The files go to `client/.browser-test/screens/<name>/`, which Git ignores.
`swamp workflow run ui-screens` runs the same command.

Capture login with sign-up closed and open. Capture a visible skeleton and
an open toast on /components. Check animation names in the browser before
the screenshot stops motion.

From `client/`, run the animation check before captures:
`pnpm exec playwright test src/features/core/tests/browser/coss-css.spec.ts`.

## Review workflow

The [UI design skill](../../.agents/skills/ui-design/SKILL.md) ends with a
fresh subagent that runs the [UI review skill](../../.agents/skills/ui-review/SKILL.md).
It receives only the person's verbatim request, a Git base ref, and changed
route patterns. It reads the diff itself and takes the changed routes and
their sibling pages with `--name current` and `--ref <base> --name base`.
Repeat `--route` for each route. The base commit must have `ui:screens`.

The reviewer reads each PNG and its JSON in both themes at both widths. It
checks scope, component use, sibling pages, and visual craft, then reports
findings without changing code. The author fixes them or reports why not.
The person must agree before the author applies a proposed document or skill
fix. These captures never use a real database or real user data.

## A screens file for each feature

Each feature with a page has a `<feature>.screens.ts` file in its
`screens/` directory, and that directory holds nothing else. It seeds fake rows with `seedThroughApi()`,
then calls `captureScreens()` from `core/tests/browser/screens.ts` with each
route pattern of the route table and the address to open. A screen with a
`state`, such as `empty`, is one more picture of the same route.

When a change keeps a page or its data between visits, add a state that
opens the page, goes to another page, and comes back with `steps`. Add a
state that comes back while the reload fails with a 5xx response. Give that
state `responsesBeforeSteps: true`, so that the page loads with no fake
response and only the load after the steps fails.

Use `steps` to open, focus, or drag a control before capture. Each step has an
action: `click`, `focus`, `waitFor`, `fill`, or `drag`. A `fill` step supplies its text in `value`. It finds its control with one of
the locators below. Without a role, `name` is the exact visible text to find. The `focus`
action moves keyboard focus to the control. Use `waitFor` for the open part,
so its image does not depend on its opening delay.
Use `within: { role, name }` to find a control inside a named region when several controls have the same name.
The capture waits for that part to have a stable position before it takes
the picture. Visibility alone can still include an entrance transition.
A step can set `width` to `phone` or `desktop` when its control exists at
only that width. The sidebar capture waits for its dialog only on a phone.

Use `action: "drag"` with `from` and `to` locators for a pointer drag. Each
locator accepts `{ role, name }`, `{ label }`, or `{ name }`
for exact visible text. The other actions accept these locators too.
The pointer moves between the element centers in ten steps with its button
down, so pointer sensors receive movement events. By default, the step drops
before capture. Set `hold: true` to capture a drop indicator before release.
The capture releases the pointer after the picture and measurements, even
when a step or capture fails. Put a held drag last, apart from `waitFor`
steps that wait for the indicator.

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

Define separate screen states for a held drag and a completed drop. Omit
`hold`, or set it to `false`, for the completed drop.
Held drags capture the current viewport. A full-page capture can resize the
viewport and cancel a drag sensor before the picture. Other states capture
the full page.

Use `offlineBeforeSteps` for connection failures. The capture loads the page
online, disconnects before the steps, and reconnects after each picture.
The shell captures a sign-out failure on the not-found route, which makes no
page-data request that could produce a second error.
Use responses for fake API failures or invalid data. Auth captures a session
check failure, and the shell captures the app fallback with an invalid user name.
On a phone, open the sidebar to render that name.

Gallery captures include the open Actions menu, the open Discard changes
dialog, the responsive dialog alone and with a second dialog open, the open
History panel, the open Invoice details popover, and help
shown by keyboard focus. Capture each state at both
widths and in both themes. A fixed base that predates these states has no
paired images for them. Report this limit. Do not change the base's commits.

Measure the page content root independently of portal elements. Routes without
a `main` element must set `contentRoot` to an explicit CSS selector, such as
`#root`. Opening a menu, dialog, or tooltip must not change which element
supplies `column`, `blocks`, or `gaps`. A route that a keep-alive outlet hides is not
rendered, so the measure skips it.
Signed-in pages set `contentRoot` to `.ui-app-content`. The sidebar inset
also has a trigger row, which is not part of the page content column.

When you add a route, add its screen in the same change. Seed rows that fill
the page as a person's data would: a long title, an empty field, and enough
rows to show the list.

A screens file checks nothing, so `pnpm run test:browser` does not run it.
`client/playwright.screens.config.ts` runs only `screens/*.screens.ts`. A
screens file can seed data through the screens helper. The
`testing/black-box-tests` rule requires screens files to take `test` from
`core/tests/browser/browser-test.ts`, and to import nothing else but the
screens helper. Accessible locators are permitted.

## What each screen gives

Each screen gives a PNG at a width of 1280 and 390, in the light and the dark
theme, and one JSON file with the measurements of each picture:

| Field                | What it is                                                            |
| -------------------- | --------------------------------------------------------------------- |
| `headings`           | Each visible heading: level, text, font size, weight, and position.   |
| `main`, `column`     | The box of `main`, and of the first element in it with many children. |
| `blocks`, `gaps`     | The children of the column, and the vertical space between them.      |
| `leftEdges`          | How many text and control elements start at each x.                   |
| `horizontalOverflow` | Whether the page is wider than the window.                            |

Capture each new transient state that the user can see (save in progress, failed
save and its rollback), not only the settled state.

For each optimistic save that a change adds, capture one state with a 5xx response (an error at the place of the change, one toast, value restored) and one with an expected 4xx (an error at the field or form, no toast).
