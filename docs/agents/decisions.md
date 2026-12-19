# Decisions

Record choices, reasons that code cannot show and resulting rules. Projects keep
their own decisions in `docs/agents/project/decisions.md`.

## Use an optimistic UI pattern, not a wrapper

Each action updates the UI before async work and decides how to correct
failures. Show errors where the change occurred.
[Optimistic UI](optimistic-ui.md) requires no helper or Logic core change.

## Leave editable template files undeclared

Ungrouped files in `scripts/template-paths.json` get normal three-way merges.
The former `sharedStarter` group required repetitive explanations for routine
edits (72 entries with 13 reasons in one project). The tradeoff is that checks
can miss new files that should be `templateOwned`.

For older projects, `finish` removes
`docs/agents/project/template-changes.json`. It leaves an empty
`template-baseline.json` while `origin/main` contains `scripts/check-starter.ts`
so the default branch check passes. Later syncs remove the baseline.

## Supply standard audio parts over audiocn logic

Reuse `registry/audio/` waveforms and the controlled coss player. Keep vendor
hooks and libraries unchanged. Paused or off-screen live waveforms repaint only
on theme changes. Reduced motion limits paint frequency.

## Backend

### HTTP

Chain Hono routes so the client infers endpoint types. Routes run across
runtimes. Each [host](hosting.md) supplies its own root and entry point. The
default uses a long-lived Node process with `@hono/node-server`.

- Hono has no built-in request validation. Zod 4 and `@hono/zod-validator`
  validate requests and infer input types. `userMessage` supplies user-facing
  defaults with per-rule overrides. After submission, `executeTask` maps server
  field paths and messages to `<name>FieldErrors`. Keep validation rules on the
  server.
- Use the typed Hono client directly. Only the server can infer the contract
  from routes, hence the client type import from `server/api`. This couples
  builds to the contract without loading server code in browsers. Reconsider a
  manual contract in `common` for a second client or server, or runtime response
  validation.
- Put business routes behind the `/api` session gate. Record exceptions in
  `PUBLIC_ROUTES` in `backend-http.test.ts`, which tests each route without a
  session. See [route classes](recipes/route-classes.md).
- Public `GET /health` checks process liveness for restarts. `GET /health/ready`
  also checks the database and returns 503 if unavailable so hosts can withhold
  traffic. Omit frequent probes from request logs.
- Apply Hono `secureHeaders` defaults everywhere. The page host sets content
  security policy. In `http-app.ts`, bodies over 100 kB get `PAYLOAD_TOO_LARGE`.
  Apply larger `routeBodyLimit` exceptions only after session checks.
- The logger Core Service needs no library. `LOG_FORMAT` selects readable
  console lines or newline-delimited JSON on stdout (default). Tests store
  entries in memory. Hono returns `X-Request-Id`. Live logs accept only UUIDs
  because callers can supply that header.

### Database

Kysely lets Storage use PostgreSQL and isolated PGlite test instances with the
same queries. Choose one engine at project creation. Dialects, migrations and
transaction semantics differ. D1 batches replace interactive transactions and
change Logic. A portability layer would add work for PostgreSQL projects without
hiding these differences. Use engine-specific SQL. Another engine requires
changes to `core/database/`, `transaction` in `compose-app.ts`,
`core/tests/index.ts` and `BetterAuthService`'s `databaseType`.

- Backend Logic alone starts transactions. The root binds every Storage class to
  one callback transaction across features. Nested transactions are unavailable.
- Keep one forward-only sequence in `core/database/migrations/` for changes
  across tables, including those in different features. Undo with a new
  migration. Use plain SQL in TypeScript modules because Kysely loads modules
  and `tsc` skips SQL files. Inline standard columns so helper updates cannot
  change history.
- Creation timestamps in seconds order filenames. `allowUnorderedMigrations`
  accommodates branches that merge out of order. Include dependencies in the
  branch.
- Generate `migrations.ts` from source filenames. Stale builds retain deleted
  files. Bundlers can merge URLs and Wrangler can leave `import.meta.url`
  undefined. `defineMigration` ignores legacy `file: import.meta.url` entries
  and the check permits removal.
- Only operator commands and tests pass this list to `MigrationLogic`. Keep it
  outside the `server/start.ts` import tree so servers cannot bundle or run
  migration SQL. Logic and Storage can stay in the App.
- `DatabaseNames` maps camelCase to snake_case to avoid PostgreSQL identifier
  quoting. PostgreSQL lowercases unquoted names. Each column therefore has two
  names, such as `createdAt` and `created_at`. Match auth column maps. Preserve
  JSON keys.
- `BaseTable`, `Database` and a real schema test enforce `id`, `createdAt` and
  `updatedAt`. Types alone cannot check migration SQL. Exempt auth tables. List
  append-only tables that omit `updatedAt`. A trigger owns that field to prevent
  missed updates. Types reject assignments. It skips unchanged rows but runs on
  bulk migrations.

## Authentication

Better Auth implements `AuthServiceInterface`. Its native Kysely adapter runs
against isolated test databases. It owns users, accounts, sessions and
verification. Use `text` for user IDs and references to support other providers.
Application IDs use `uuid`.

- Expose only application `/api/session` wrappers. Keep the SDK client and
  routes private. Sign-in, sign-out and sign-up use the SDK request handler to
  preserve origin checks and rate limits. Return session cookies only. HTTPS
  `BETTER_AUTH_URL` enables `Secure`. Log SDK severity with "Authentication
  event" and omit private text and details.
- Enforce limits in every environment. Better Auth otherwise enables them only
  when `NODE_ENV` is `production` and uses per-process counters. Database
  counters span instances and isolate tests. Sign-in and sign-up each permit
  three attempts per address per ten seconds. Use the socket or
  `APP_CLIENT_ADDRESS_HEADER` behind a trusted proxy. Replace caller values in
  the private SDK header. Unknown addresses share a counter.
- Restrict CORS to configured origins. Check trusted origins again on each
  `/api` mutation. Enforce access on the server. Client guards aid navigation.
- The root injects `APP_ACCOUNT_MODE` as `AccountPolicy`. One setting selects
  between two tested modes with standard Better Auth records. Customize
  admission in `AuthAccessLogic.isAllowed`, which checks every request.
  Single-owner mode returns 403 for other emails even with valid sessions.
  `AuthSignUpLogic` explains registration refusals. The SDK independently blocks
  sign-up if Logic fails. `auth:setup-owner` creates `APP_OWNER_EMAIL` without
  defaults or credential replacement.
- Open registration at `/sign-up` signs users in immediately. Anyone can claim
  an unverified address and see whether it exists. Before public use, add email
  delivery, verification and self-service password reset. There are no roles.
  All accounts have equal access rights. Each feature controls record access.
  Scope private Storage queries to the signed-in user.
- `APP_TWO_FACTOR` accepts `off` (default), `optional` or `required`. Use
  `required` for sensitive data. Keep the plugin, `twoFactor` table and
  `user.twoFactorEnabled` in all modes to avoid migrations. Turning it off
  blocks setup and preserves existing factors.
- `requireSession` supplies factor state. In `http-app.ts` place
  `requireTwoFactorSetup` after `/me`, `/errors` and `/two-factor`. Put new
  routes in this app below it so required enrollment applies.
- Operators with server and database access use CLI-only `auth:reset-password`
  or `auth:reset-two-factor`. Both end all account sessions and preserve records
  that account deletion would remove. Operator access suffices. The template has
  no email service for recovery. Factor reset also disables the factor and
  clears trusted browsers.
- Startup creates no users and runs no migrations. Review dependency updates
  before `db:migrate` on populated databases. Auth runs first so application
  tables can reference it.

## Frontend

React and Vite support a separate Hono API and single-process integration tests.
A small single-page app needs neither framework mode nor server rendering.
Declarative React Router uses `BrowserRouter` live and `MemoryRouter` in tests.
The class error boundary's "Try again" remounts the failed subtree. This avoids
an extra package and a page reload. Only Services and `main.tsx` may use browser
globals.

Use stock Base UI coss parts directly before shadcn. Avoid single-part wrappers.
[Composites](ui-components.md) need a repeated pattern, smaller API, layout-only
styling and a `/components` example in addition to the `registry/`
implementation. Only the responsive dialog and the stacked toast provider
replace a stock part. Use the responsive dialog on pages. It keeps coss part
names and adds a mobile bottom sheet. No coss part stacks a toast's action under
its text, so the stacked toast provider replaces `ToastProvider`. Only the client
disables `exactOptionalPropertyTypes` so generated files compile unchanged.

## More decisions

See [testing](decisions/testing.md), [tooling and sync](decisions/tooling.md)
and [TypeScript and lint](decisions/typescript.md).
