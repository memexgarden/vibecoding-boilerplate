# Error tracking

`app.services.errorCapture` sends reports to coss toasts and private user
history. Capture failures and resolve the same key after success.

```ts
await services.errorCapture.capture({
  level: "error",
  key: "export:report",
  title: "The export failed",
  message: "The server could not make the file. Try again.",
  source: "frontend",
  path: "/reports",
  details: { requestId },
  retry: () => runExport(),
});
```

- Levels `info`, `warning` and `error` use Badge variants `success`, `warning`
  and `destructive` respectively. Sources are `frontend` and `backend`. Path,
  JSON details and retry are optional. Exclude credentials.
- Use a stable operation and route pattern key (500 characters maximum for
  capture and resolution). Exclude record IDs and concrete feature paths. On
  multiple routes derive patterns with `matchRoutes` as in `routes.tsx`.
- Repeats update the open row's count, time, level, message and details. They
  restart the same toast. After dismissal or
  `await services.errorCapture.resolve("export:report")`, recurrence creates a
  new row.
- `listen(listener)` returns an unsubscribe function. `ErrorsLogic` manages
  rows, writes, retries and toasts. The listener receives capture and resolution
  events. Both methods return Promises for the send attempt. History failures
  neither propagate nor generate reports.

## Automatic capture

Requests report network failures and 5xx responses with plain titles. Details
include the method and path without the query string. Response failures also
include status, error code and request ID. Success resolves a known open error
for the method and route pattern without waiting for history. Skip aborts,
history routes and 4xx responses. Handle expected refusals inline. Logic reports
unexpected 4xx errors explicitly.

For caller-managed tasks, disable both automatic actions with
`{ init: { capture: false } }`. The client strips this option before transport.
Use `isReportableApiFailure` from `features/api/client/api-client` before
capture and use `Effect.tapError` so `executeTask` or `KeyedSavesPlugin` retains
the failure. Correct [optimistic state](optimistic-ui.md#example) and resolve on
success. Keep reporting outside base Logic and hooks.

- `AuthGlobalPlugin.checkSession()` leaves initial failures to the session gate
  with automatic capture off while signed out. Signed-in refreshes retain
  automatic capture and resolution because the gate keeps the page open.
- `ErrorBoundary` records available source positions. Try again remounts the
  tree. Navigation removes retry and keeps the open row.
- Start `BrowserErrorCaptureService` once per browser session for window errors
  and unhandled Promise rejections in the live composition.

## Sidebar and list

Place `ErrorTrackingProvider` below toasts and above the app error boundary.
Pass `userId` or `null` for toast-only visitors. User changes replace Logic,
remove listeners and close toasts.

Import `<ErrorsSidebarEntry />` from
`features/core/ui/registry/errors/errors-sidebar-entry`. Add it inside the stock
coss sidebar. It shows a warning icon and open count and opens a stock Sheet on
phones and desktop. The Sheet has level, state and last-seen filters, expandable
details, Dismiss and Retry. Retry callbacks exist only in the current browser
session. Both parts appear in `registry.json`. The component library
demonstrates `ErrorHistory` with fake rows for every level.

`ErrorHistory` has no heading. Add one with `FrameHeader` and `FrameTitle`
inside a `Frame` if needed. `emptyState="compact"` uses one muted line without a
card. With empty history it hides the filters. With no matching rows it keeps
the filters and says "No errors match these filters". Retain local display IDs
as React keys to preserve focus after saves.

## Storage and privacy

Scope every `tracked_error` query to the authenticated owner. A partial unique
index keeps one open row per user and key. An atomic upsert increments the
repeat count. Rows store first- and last-seen, resolution and dismissal times,
JSON details and the standard timestamps and trigger. Use private no-cache
responses. Account deletion removes history. Keep reports on the application
server.

Filter on both client and server. Remove queries, full URLs, emails and
credentials. Never capture request bodies or headers. Keep method, route,
status, error code, request UUID and numeric or stack positions. Treat filtered
text as private.

Queue offline changes in memory without a save toast. Retry on reconnect,
capture, resolution or reload. Browser closure loses unsent changes. Durable
delivery requires project retention and privacy rules.

Drop rejected 4xx reports from the queue. Non-network write failures show only a
live toast. History API failures offer Retry history. Failed dismissal restores
the row in place, names the error in a toast and requires another dismissal.

A project scheduler can run `pnpm --filter server errors:history prune 90` to
remove reports closed over 90 days ago. Open reports remain.
