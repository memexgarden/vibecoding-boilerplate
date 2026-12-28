# Testing

Use `write-integration-test` for cross-layer behavior and `write-black-box-test`
for client workflows. See [testing decisions](decisions/testing.md) for the
reasons and performance settings.

## Choose the test by risk

Identify the likely defect, observable harm and gap in existing checks. Keep
useful tests beside the code or in shared fixtures. Avoid tests of constants,
types, implementation steps or forwarding already covered by callers. Small
access decisions can still warrant tests.

- Use Vitest `unit` (`*.unit.test.ts` or `*.unit.test.tsx`) for stateless
  functions without an app or database.
- Default to `setupLogicTest` for every UI path. Keep plugins, client, handlers,
  validation, Logic, adapters, Storage and events real. `setupLogicTest` runs in
  process with the same PGlite snapshot as `createTestBackend`. Never switch to
  a backend entry just to skip UI Logic.
- Use `createFullApplication` for cross-layer cases or `createTestBackend` from
  `server/testing` for backend behavior only if no UI Logic entry exists.
  Examples include middleware, schema, CLI, workers and authorization requests
  the UI cannot send. Keep real dependencies and an isolated database.
- Render components only for React behavior such as `useLogic` lifecycle and
  `KeepAliveOutlet`. Use visual checks for cosmetic edits.

[Black box coverage](#black-box-tests) applies independently.

## When to run which tests

[Fast mode](../../.agents/core/development/fast-mode.md) postpones new tests,
black box runs and `pnpm run check` for a prototype until hardening.

- During development run only the tests that the change adds or affects, for
  example `pnpm run test:feature src/features/<feature>/<file>.test.ts`. It
  builds common and server first.
- After TypeScript changes run `pnpm run typecheck` and `pnpm run lint`. Run
  `pnpm run build` after changes to compiled code or package exports.
- Run `pnpm run check` before a push and before you report completion. It runs
  `ci:checks`, not the application tests.
- The full suite is part of the pull request flow, not of feature work. The
  shipping commands [select](ci.md#draft-ci-or-local-checks) draft CI or a local
  run, unless the person or the project chooses.
  Outside that flow run it only when the person asks.
- The full suite does not include the black box scenarios. Run the affected
  ones yourself. [Scheduled runs](ci.md#black-box-workflows) cover them all.

## External APIs

No automated test calls an external API. This applies to unit, integration,
browser, black box and native tests, and to the backend that they start.

- Answer each external call from a recorded real response, or from an injected
  fake of the external service such as `FakeAIService`. Then a test knows which
  output to expect, costs nothing and does not fail with the provider.
- Record a response once from the real provider and redact it as
  [replay](#external-transport-replay) describes. Never invent provider output
  that a test presents as real.
- A call without a recording fails the test. Never fall back to a live call.
- For black box tests the app under test gets the replay when it starts, in
  `testing/e2e/project.ts`. Scenarios do not know about it.
- Checks against a live provider are separate, explicit commands, such as
  [evals](evals.md). They never gate a pull request or a release.

## Functional bug fixes

Questions alone are read-only. A requested functional fix includes a focused
regression without further permission. For a fault in a
[fast mode](../../.agents/core/development/fast-mode.md) prototype, hardening adds it.

1. Reproduce at the cheapest sufficient layer. Reuse an existing case when
   possible. Add or correct the assertion before fixing the cause.
2. Observe the expected failure, fix the cause and rerun that case.
3. Verify a bounded mutation such as a wrong expectation fails. This tests
   sensitivity only. Historical proof needs the original failure.
4. Report command, selection, revisions, failure and result. Report startup,
   setup, missing capture and device problems separately as blocked proof.

For E2E, run identical scenarios and assertions against separate base and head
builds with isolated data via `pnpm run test:e2e:proof`. Use
`pnpm run test:e2e:mutate` for sensitivity. Run recurring browser proof in
[focused CI](ci.md#focused-regression-proof). Avoid unrelated suites and live
provider sweeps.

## Outcomes and setup

Assert only relevant records, relationships, durable events, projections,
permissions and recovery. Query `backend.db` directly to check Storage. Never
add production methods just for tests. Check full state or intermediate states
only when required. Hold requests for timing, cancellation, optimistic updates
or duplicate submissions. Failures can leave intentional partial results. Verify
refusals and side effects.

Prepare unrelated prerequisites through APIs or trusted fixtures. Use trusted
backend operations without a route. Insert rows only for otherwise unreachable
conditions. Never perform the tested action or create its outcome during setup.

## Rules

- Keep integration internals real. Prohibit `vi.mock`, `vi.spyOn` and `vi.fn`.
  Use [HTTP replay](#external-transport-replay) for provider adapters. Business
  tests may inject external fakes such as `FakeAIService` through the test root.
  Keep deterministic clock, browser and cookie controls.
- Trigger failures through input, access, database or transport conditions.
  Extend fixtures when necessary. Never hide a missing dependency with success,
  an empty result or a live fallback.
- Give each test an isolated app and database. Never erase shared data, use
  production resources, pass production credentials to shared runners or weaken
  schema, RLS or application interfaces.
- Keep test data small, as [Size of test environments](#size-of-test-environments) says.
- Register extra cleanup through `onTestFinished`. Never use `it.concurrent`
  with app fixtures. Cleanup requires serial tests within files.

### Size of test environments

PGlite snapshots keep the default tests small. Seed once and copy the snapshot
for each test. These rules apply when a project adds a service that its tests
must run for real, such as a search engine or object storage.

- Give each worktree its own environment, but not its own seeding. Save one
  seeded copy in the primary checkout's `.cache/`. Start environments from an
  APFS clone (`cp -c -R`) on macOS, which uses disk space only for changes.
- Key the copy by its inputs: migrations, service versions and the seed
  catalog. Give it an age limit. Save it only after all background work
  succeeded, or each environment repeats and pays for the missing work.
- Leave out API keys, ports and addresses. Each environment sets its own.
- Set the space that services reserve. Defaults for production servers, such as
  write-ahead logs and one index segment for each CPU core, can take far more
  space than the data.
- Several worktrees test on one computer at once. Start services with their
  smallest settings for memory, workers and CPU cores by default. A setting for
  one environment wins over that default.
- A run stops each service, device and browser that it started, also after a
  failure or Ctrl-C. It never stops or takes over one that another run or a
  person started.
- Reuse one environment for a task and delete it after its tests pass.
- Measure the space after a test run, not only after the start.

Memex went from 340 MB and 88 seconds for each environment to 10 MB and 11
seconds. It takes 20 MB after a test run.

## The fixture

[setupLogicTest](../../client/src/features/core/tests/full-application.ts) runs
the typed client, HTTP app and authentication in process with real `Request` and
`Response` objects and isolated PGlite by default.

- `logic` initializes unless `skipInitialization` is true. Initialize `global`
  before calling plugins. Pass `global.plugins.<name>.reader` to consumers.
- Inspect `frontend.browserStorage`, `backend.db` and both apps'
  `services.logger.entries`. Use `httpApp` for route contracts.
- Both snapshots contain `owner`. Only the default signed-in snapshot includes a
  session and sign-in rate-limit row. Use `authenticated: false` to start signed
  out. Switch `accountMode` from `singleOwner` to `openSignUp` for registration.
  Pass project inputs through `backendOptions`.
- `restartBackend()` retains data. Fixture cleanup stops Logic before closing
  backends. Direct `createTestBackend` callers register
  `onTestFinished(() => backend.close())`.

### The project's side of the fixture

`server/src/features/core/tests/api.ts` manages lifecycle. The project
[composition root](../../server/src/features/core/tests/index.ts) supplies the
database and these fixture operations.

- `createDatabase({ snapshot })` isolates each test.
  `createDatabaseSnapshot(options)` returns a `DatabaseSnapshot` buffer or file
  path for workers.
- `migrateTestDatabase({ app })` applies the schema.
  `createTestOwner({ app, credentials })` uses trusted Logic.
  `signInTestOwner({ app, owner, credentials })` returns session cookies.
- `attachTestServer({ server, fetch, app })` starts upgrade handlers and returns
  a stop function.

`createApp` takes `db`, `authBaseUrl`, `trustedOrigins`, `accountMode`,
`twoFactor` and `secret`. Set `twoFactor` through `backendOptions` to `optional`
or `required` (default `off`). Generate codes with `TestApp.authenticator`.
Projects own captures and typed helpers such as `schemaTools`.

### Transport controls

The cookie-aware `transport` calls real handlers. Use `holdNextRequest()` before
backend receipt or `holdNextResponse()` after handling. Await `reached`, check
state and call `release()`. Cancellation rejects held requests. Use
`goOffline()` and `goOnline()` for connectivity or
`failNextRequestAtGateway(status)` for a plain-text failure before receipt.

### External transport replay

Inject
[createExternalHttpReplay](../../server/src/features/core/tests/external-http-replay.ts)
from `server/testing` as `fetch`. Exercise the real adapter with ordered HTTP
text or network failures. Match method, URL, specified headers and exact body.
Check wire format, retries, errors and parsing.

Record source, provider, time and redactions. Sanitize both directions. Use
`[REDACTED]` for headers. Replay rejects stored credential headers and URLs
containing credentials. Preserve tested behavior in bodies. Use real captures
for provider expectations. Synthetic exchanges test only the helper or adapter
contract. `ReplayAIService` bypasses parsing and can call live services.

Call `assertExhausted()` during cleanup. Missing, invalid, unexpected,
misordered or unused exchanges must fail even after caught errors. Never fall
back to live calls. Apply this policy to process replay too.

## A second test host

Default to Node. For runtime-specific behavior, add a Vitest project and alias
`server/testing` to its fixture. Preserve outcomes and database semantics.
Supply database setup independently of Node's `global-setup.ts`. Unit tests skip
both. If per-test cloning is impossible, isolate by file with distinct IDs and
case-scoped reads. Use Istanbul for `workerd`.

## Browser tests

`pnpm run test:e2e` runs `testing/e2e/scenarios/` with `@e2e-dev/web` and
optional `@e2e-dev/mobile`. Root `e2e.config.ts` forwards to the suite. Run affected scenarios locally
during development. The pull request flow does not run these scenarios. Railway runs `black-box-suite.yml`
via project `black-box-schedule.yml` manually or on schedule (daily at 00:00 UTC
for new projects).

### Build checks

`pnpm run test:browser` checks built assets, routes, cross-origin cookies, API
URLs and error boundaries across two origins. Local and ready pull request
checks run `test:browser --forbid-only` and `test:live-start` for uncached
inputs. Local checks skip a job that the project lists in `hostedOnly`; see
[CI](ci.md#draft-publication-and-readiness).

Build tests and screens use
`client/src/features/core/tests/browser/browser-test.ts` and Playwright sets
`BUILD_COMPONENT_GALLERY=1`. Both `authenticated` and `needsBackend` default to
true. Set `accountMode` as needed. List parallel static specs in `STATIC_SPECS`
in `client/playwright.config.ts` with `needsBackend: false`. Abort
`BACKEND_ORIGIN` calls. Run backend specs with `workers: 1` and call
`acquireBackendPortLock()` before binding `BACKEND_PORT`. Intercept other
responses only for unreachable builds.

## Black box tests

### Coverage policy and manifest

People confirm named workflows and stability. Cover every stable workflow. Map
each `client/src/features/` folder in `testing/e2e/black-box-coverage.json`.
After you change a feature that is missing there or `unstable`, ask the person
to confirm its workflows and stability. Do not ask again while its issue is open.
[Fast mode](../../.agents/core/development/fast-mode.md) asks too, but adds the
entries only when it hardens the feature.

- Under `workflows`, mark each `covered` with existing `scenarios/*.e2e.ts`
  paths or `unstable` with a beads `issue` and optional `note`.
- Use feature `status: "unstable"` with an issue for changing features, or
  `status: "not-applicable"` with a reason for internal folders.

Both `pnpm run check` and CI run `pnpm run check:black-box-coverage`. It rejects
invalid JSON, unknown fields, references to nonexistent feature folders, broken
paths and `legacy` status. [Old specs](sync.md#old-black-box-tests-of-a-project)
do not count. Missing entries and unstable items produce warnings and CI
summaries, but no pull request comment. Scheduled full runs report their results
as described in [black box workflows](ci.md#black-box-workflows). Tell the
person about warnings and any open `black-box-failure` issues without blocking
work.

### What each stable workflow covers

Exercise success, persistence after reload or reopen, each input class and its
boundaries, invalid input, missing sessions, denied access and connection
recovery. Leave races and redundant permutations to lower layers.

### Rules of black box tests

- Follow only the path a real user regularly takes. Never use alternative
  internal routes, legacy entry points, or test-only shortcuts to complete a
  workflow or work around a failure or environment limitation. If the real user
  path is blocked by test setup, fix the setup or stop and report the test as
  blocked instead of routing around it.
- Scenarios import only `e2e`, `@e2e-dev/*`, shared `page-objects/` and
  `fixtures.ts` under `testing/e2e/`. No app imports or direct `fetch()` in
  scenarios or page objects.
- Put prerequisites in `fixtures.ts`. Never perform the tested action or create
  its result during setup. Call `resetApp(app, browser)` before each test for
  fresh data via `POST /__e2e/reset` and cleared cookies.
- Share one page object per screen. Query only by role, label or accessible
  text. Keep assertions in scenarios and element queries in page objects.
- Wait for observable results. Confirm the destination before checking
  disappearance. Keep business logic and persistence real. Replay
  [external APIs](#external-apis).

## The live start check

`pnpm run test:live-start` checks readiness, reconnection and `SIGTERM` with
isolated PostgreSQL. Only the template checks owner refusal, access limits and
blocked read cancellation after disconnect.

## Rendering benchmark

A project opts in with `testing/performance.project.mjs`. Without it there
are no performance checks, settings or skip reasons. The template-only
`testing/performance.template.mjs` benchmarks the component gallery.

`testing/performance/` is the runner. Do not change it in a project. It starts
the app, opens five fresh browser contexts per width (1280 and 390 px), blocks
other origins, counts React and browser work in each phase (open, expand,
collapse, scroll, return), checks the samples and compares medians with the
baseline. The default export of the registration gives:

- `dataset` and `journeyVersion`. Change them with the data or the journey.
- `automatic.local` and `automatic.hosted`: turn on each automatic check.
- `paths.include` and `paths.exclude`: Git pathspecs that select when to run.
  Include UI, styles, frontend logic, shared components, rendering dependencies,
  build configuration and benchmark data. Leave out backend-only code,
  migrations, documents and unrelated tests and tools. The registration,
  baseline and runner always count.
- `environment` (optional): other variables that the build or app reads.
- `metrics`: the work counts to compare, and `threshold` (0.2 for 20%).
- `probe.rows` and `probe.rowKey`: list rows and their ID attribute.
- `chromium()`: the Playwright Chromium of the project.
- `start()`: builds and starts the app, and returns `{ origin, stop }`.
- `journey({ page, origin, width, phase, afterPaint })`: runs each phase in
  `phase(name, interact)`, checks the layout and returns `{ target }`, the
  element that each run acts on. `interact` can return `{ timings }`.

Import heavy modules inside the functions. The hosted plan step loads the
registration without installed dependencies.

### Commands

- `pnpm run ci:local:project` is the automatic local check. With local checks,
  `pr:ready`, `pr:ship` and `pr:push` run it last. With remote checks, `pr:ship`
  and `pr:push` run it alongside draft CI and the local review. It needs
  `automatic.local` and a rendering input that changed since the merge base with
  the default branch. It can [reuse a pass](#reuse-of-local-passes).
- The `Rendering benchmark` job of `ci.yml` is the automatic hosted check. It
  selects against the pull request's base branch and always measures its exact
  commit.
- `pnpm run benchmark` runs and compares now.
- `pnpm run benchmark:update` runs and writes the baseline.

First run `pnpm run test:browser:install`.

### Reuse of local passes

A local pass counts for later commits while all its inputs stay the same:
working tree and `.env*` files, installed packages, build variables, Node,
system and browser. Outside the registered paths, documents, agent and CI files,
`lint/` and test files do not count. Reuse prints the `REVIEW` lines again. A
new run first removes the pass of its inputs, so a failure leaves none.

### Baseline

Commit the baseline (`testing/performance.project.baseline.json`). It records
the medians, dataset, journey version, browser version, widths, repeats, phases
and metrics. No normal run or merge writes it. Update it only for a reviewed
performance change, a new dataset or journey, or an incompatible browser. Give
the reason in the commit.

A missing or incompatible baseline, an invalid or incomplete run and a layout
error fail the check. Compare only counts that repeat on one machine: React
commits, mounts, updates and unmounts, row measurements and remounts, layouts
and style recalculations. Timings, paints and frames are diagnostics. Before you
turn on hosted runs, check that they give the counts of the baseline.

A median above the threshold, or new work where the baseline has zero, prints
a `REVIEW` line. It does not fail the check and needs no approval. An agent
reports each one to the person in the conversation. Only on operator request,
set `RENDER_BENCHMARK=skip` and `RENDER_SKIP_REASON` for one automatic command.
A skip records no pass.

The gallery build enables `/components` with `BUILD_COMPONENT_GALLERY=1`.
Never deploy this setting.

## Coverage

Vitest coverage is diagnostic. No numeric or file quotas apply.

## Enforced by lint

`testing/logic-tests` checks integration boundaries and concurrency.
`testing/black-box-tests` checks scenarios and screens, excluding build checks.
`testing/no-fixed-date-in-expect` requires clock-derived dates or a fixed clock
in `*.spec.ts`, `*.api-spec.ts` and `*.e2e.ts`. Types check `executeTask` state
fields. Review risk and setup manually.
