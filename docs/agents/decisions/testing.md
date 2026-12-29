# Testing decisions

[Testing](../testing.md) defines coverage and proof. Select unit and integration
checks by failure risk. File quotas reward execution without assertions. Keep
useful tests and use coverage reports for diagnosis.

- Stateless invariants need no application. UI paths use `setupLogicTest`. It
  costs about as much as `createTestBackend` and exercises plugins, client, HTTP
  handlers, authentication and storage without a listening server. Reserve
  backend entry tests for paths without UI Logic.
- Keep internals real. Direct database reads can detect Storage defects. Use
  root provider fakes for business tests so prompt edits do not break them.
  Adapter tests require ordered, redacted HTTP captures with provenance. Fail on
  missing or unused exchanges. Eval output replay cannot verify the wire
  contract. Never fall back to a live call. Captures establish only recorded
  behavior.
- Render React infrastructure such as `useLogic` and `KeepAliveOutlet`. Keep
  browser build checks for assets, cookies, routing and error boundaries.
- Cover every stable user workflow through official `e2e` engines so a rewrite
  can reuse scenarios. Lint isolates setup in `testing/e2e/fixtures.ts` and
  screen interactions in shared page objects. `start-app.ts` resets via
  `POST /__e2e/reset` before each scenario. Setup must leave the tested action
  to the client.
- People decide scope and stability in `testing/e2e/black-box-coverage.json`.
  `check:black-box-coverage` rejects invalid manifests and broken paths. Missing
  or unstable workflows trigger CI warnings. In December 2026 the pull request
  comment was removed, and scheduled reports replaced it. Old Playwright
  specs may remain outside the manifest. Duplicate suites doubled maintenance,
  so the template removed those specs, their mutation script and `legacy`
  credit.
- Assertion mutation proves that a test detects a wrong result. Historical proof
  needs the actual failure on the base. Setup and device failures block that
  proof. Native proof needs the app and device. Projects own composition,
  captures, database setup and native targets. Keep resources run-specific and
  private credentials off shared runners.

## Test and CI performance patterns

### Database and worker isolation

Vitest runs `unit` without database setup and `application` with snapshots. Use
Node unless behavior requires another runtime. Other hosts must preserve
isolation and outcomes.

`global-setup.ts` writes migrated PGlite snapshots with and without an owner
session to temporary files. Workers avoid repeated migrations, password hashing
and buffer transfers. Each worker pools one or two instances per snapshot.
Concurrent handles need separate instances. Before reuse, check the schema
fingerprint, run `DISCARD ALL` and restore golden `public` tables and sequences
(about 2 ms). Reject queries after `destroy()`. Across 1,500 tests, pooling more
than halved `pnpm run test:app` time and cut the slowest file by 86%.

In `client/vite.config.ts`, `isolate: false` reuses modules and WASM. Enable
`restoreMocks`, `unstubGlobals` and `unstubEnvs`. Each test owns its app and
database handle. Reverse `onTestFinished` order stops Logic before database
cleanup. Run app tests serially within files and parallel across files. Use fake
timers, bulk fixtures and small files. Avoid new databases for read-only checks.

`WeightedBalancedSequencer` weights files by test count and
`file.project.name !== "unit"`, including extra hosts. Schedule heavy files
first. Cutting five shards to three saved 57% of billed compute at similar
elapsed time.

### Browser and CI

In `client/playwright.config.ts`, `chromium-static` uses `fullyParallel: true`,
`needsBackend: false` and up to four workers. Abort `BACKEND_ORIGIN` requests to
isolate other servers. This more than halved browser time. Keep `chromium`
serial for backend and older specs. `acquireBackendPortLock()` in `origins.ts`
protects `BACKEND_PORT` across processes. Cache one database template per
worker. Override projects and workers in `client/playwright.screens.config.ts`
for serial screen captures.

[CI](../ci.md#job-selection) shares the `scriptTests`, `browser` and `liveStart`
hashes with local checks. Local `appTests` runs both Vitest projects together.
Hosted CI splits that key by project to reuse a pass of either suite.
Drafts without `remote-babysit` get only quick checks. Ready pull requests need Checks
and all uncached jobs before merge, except `ready_for_review` reuses Checks and
the rendering benchmark when Draft CI already passed on the exact merge commit.
`Script tests` runs in three weight-balanced shards. Pending evidence cannot pass.
[Local checks](../ci.md#draft-publication-and-readiness) compare each job with
the merge base of `origin/main` and previous passes. `check:app-test-inputs` prevents Vitest
loading excluded TSX, CSS, screens or browser tests. Cache passed hashes in
`.git/pr-ready.json`. Separate script tests and filter project deploy checks by
path. Install Playwright without `--with-deps`. Compile CSS directly with
`@tailwindcss/node` and `@tailwindcss/oxide` for `check:coss-css`.

The template owns `black-box-suite.yml`. Projects can change or disable the
schedule and request manual runs in `black-box-schedule.yml`. The template runs
twice weekly to save minutes, new projects daily. Railway runs read-only. A
GitHub runner maintains one failure issue with a repair prompt and closes it on
recovery. A separate GitHub job writes a summary of each full run on `main`,
compares it with the previous one and sends scheduled runs to one Slack channel
for all projects.

## Test separation and timing

Use `.unit.test.ts(x)` for isolated tests, `.test.ts(x)` for application
fixtures and `.spec.ts` for Playwright. Keep user workflows in the E2E suite.
Assert pixels only for visual requirements. Put constants in lightweight
modules and use type-only imports for types. Keep browser contexts and
database state isolated when sharing workers. Use the local worker limits.

Run `pnpm run check:test-structure`. It follows imports through helpers.
Wait for the result. If the test checks elapsed time, explain why on the
line before the wait with `// test-clock: <reason>`.

Review advisory timings in the log, GitHub job summary or local
`.cache/test-timings/`. A file gets a flag above 1 s for units, 15 s for
application tests, 30 s for browsers or 500 ms for Vitest collection.
Browser time sums test attempts, including retries. Compare runs with
similar load. A rise above 20% gets a flag when a matching successful
run is available. Fresh CI runners might have no prior run. Investigate
imports, fixture setup and waits. Timing flags never block a change.
