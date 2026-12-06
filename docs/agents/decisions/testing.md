# Testing decisions

The policy is in [testing](../testing.md). These decisions explain the boundaries.

- For non-black-box tests, select tests by meaningful failure risk and match
  the layer to our architecture. Pure stateless invariants use unit tests with
  no app startup. Any behavior reached through the UI defaults to UI Logic
  integration (`setupLogicTest`), which runs in-process at the same speed as
  `createTestBackend` while exercising the API client, global plugins,
  handlers, Logic, and database together. Backend/HTTP entry tests stay
  limited to paths with no UI Logic entry point (HTTP middleware contracts,
  schema checks, operator scripts, background workers, and crafted HTTP
  authorization requests).
- Black box tests are decoupled from risk-only selection and aim for 100%
  coverage of stable user-facing features. The main goal is to support a
  complete rewrite or refactor of a project against its black box suite
  without rewriting the tests. Because black box scenarios are not coupled to
  internal architecture, covering every user-visible rule (main path, reload
  persistence, input boundaries, and user-facing failures) makes a rewrite
  verifiable.
- Stability and workflow scope are human product decisions, so black box
  coverage is tracked by named workflow in the project-owned manifest
  `testing/e2e/black-box-coverage.json` rather than enforced as a hard CI
  failure on unstable work. `check:black-box-coverage` fails only on an
  invalid manifest or broken scenario path, while missing features and
  `unstable` workflows emit prominent CI warnings and sticky PR alerts so
  coverage gaps stay visible without slowing rapid iteration.
- The template removed its old Playwright black box specs, their mutation
  script, and the `legacy` status of the manifest. Each workflow that they
  covered now has a scenario in `testing/e2e/scenarios/`. Two suites of the
  same workflows doubled the upkeep, and a `legacy` entry counted a spec that
  a rewrite could break as coverage. A project can keep its own old specs
  outside the manifest. They then count for nothing in the coverage.
- The template owns the suite (`black-box-suite.yml`, a reusable workflow),
  and each project owns its schedule (`black-box-schedule.yml`). A project can
  change when the suite runs, or stop the scheduled runs, without a change to
  a file from the template. The template runs the suite two days a week to
  limit its CI minutes, and `start-project` gives a new project a daily run.
- File pairing and numeric code-coverage quotas for unit and integration tests
  reward execution without useful assertions. Keep Vitest coverage reports as
  diagnostic information. Preserve existing useful tests, but require no unit
  or integration test for trivial forwarding already protected by its caller.
  Risk, not line count, decides whether an exclusion is sound.
- Functional bug fixes include focused regression work without another opt-in.
  Question-only requests stay read-only. Cosmetic-only changes use visual
  checks. Unavailable reproduction remains an explicit blocker.
- Integration tests retain real application internals. Substitution inside
  Logic, internal parsing, persistence, or events could hide the failure of the
  path the test claims to protect. Provider adapter tests use external raw HTTP
  replay with real redacted captures to verify the wire contract, while app
  business-logic tests may use a fake external provider from the test
  composition root (such as `FakeAIService`) alongside deterministic runtime
  controls so prompt edits do not break unrelated feature tests.
- External replay matches ordered requests and keeps capture provenance and
  redactions. Missing or unused captures fail, and there is no live fallback.
  Eval-level `ReplayAIService` output substitution does not meet the provider
  adapter replay contract. A capture checks recorded behavior, not the current
  provider.
- Assert relevant records, relationships, durable events, projections, and
  recovery. Full-state snapshots and intermediate task states need a contract
  reason. Direct database reads check production Storage independently.
- Programmatic prerequisites avoid repeating unrelated UI paths. Setup cannot
  perform the tested action or manufacture its outcome. E2E still performs
  that action through the actual client.
- Real-app integration runs in one process through the real API client and
  HTTP handlers. It needs no listening server, while validation, auth,
  delegation, error mapping, and database behavior still run.
- App tests own their application and isolated database state. A migrated
  PGlite snapshot avoids repeating schema setup and password hashing, and a
  second snapshot includes the owner session. `global-setup.ts` writes both
  snapshots to temporary files and passes their paths to workers. Each worker
  reuses a private PGlite instance per snapshot, resets `public` tables to a
  golden copy before each reuse, and gives each test a scoped handle that
  refuses queries after `destroy()`. Simultaneous handles in one worker use
  separate instances. Projects supply their own engine and composition without
  changing the shared fixture lifecycle.
- The Vitest `unit` project has no database global setup. The `application`
  project retains snapshots and existing tests. Both run on Node unless the
  behavior requires a DOM or another runtime. Another backend host uses the
  same outcome rules and equivalent isolation.
- `client/vite.config.ts` sets `isolate: false`, `restoreMocks: true`, and
  `unstubGlobals: true` so Vitest workers reuse loaded modules and PGlite WASM
  across files instead of re-importing everything per file. Each app test owns
  its application and database handle. `WeightedBalancedSequencer` identifies
  application files by `file.project.name === "application"` so split test
  files keep their true shard weight.
- App fixture cleanup uses `onTestFinished` in reverse registration order, so
  Logic stops before its database closes. App tests run serially within a
  file; separate files can run in parallel without sharing data.
- `client/playwright.config.ts` splits static UI build checks into a
  `chromium-static` project with `fullyParallel: true` and `needsBackend: false`
  across up to 4 Chromium workers. Static specs abort requests to
  `BACKEND_ORIGIN` so background API probes never reach another worker's server.
  Backend specs share `BACKEND_PORT` across workers through
  `acquireBackendPortLock()` in `origins.ts` and cache one database template per
  worker. `client/playwright.screens.config.ts` overrides `workers: 1` and
  `projects` so `pnpm run ui:screens` stays serial and runs only screen files.
- React-only infrastructure, such as `useLogic` lifecycle and
  `KeepAliveOutlet`, retains rendered checks. Product behavior belongs in
  Logic or client E2E rather than another rendered component test.
- Official `e2e` engines own new web and optional native scenarios. Keep
  scenarios decoupled from implementation: isolate all prerequisite setup
  behind the single project-owned adapter `testing/e2e/fixtures.ts`, require
  one shared page object per screen under `testing/e2e/page-objects/`, reset
  the database before each test via `POST /__e2e/reset` in
  `testing/e2e/start-app.ts`, and enforce these boundaries with lint. Keep
  specialized browser build checks for distinct risks, including built assets,
  cross-origin cookies, route loading, and error boundaries.
- The full E2E black box suite runs on Railway CI on a schedule and stays
  optional locally, while the PR local loop mirrors `ci.yml` through shared
  input hashes in `scripts/ci-inputs.ts` before pushing. `pr:ready draft`,
  `pr:ship`, and `pr:push` run `ci:checks` or `ci:checks:fast`, plus
  `test:app`, `test:browser --forbid-only`, and `test:live-start` only when
  their job input hash differs from `origin/main` and from earlier passed
  hashes in `.git/pr-ready.json`, plus an optional `ci:local:project` script.
  `check:app-test-inputs` verifies that no Vitest test loads an excluded `.tsx`,
  `.css`, screen-capture, or browser-test file at runtime. The project's
  `.github/workflows/black-box-schedule.yml` runs the full black box suite of
  `.github/workflows/black-box-suite.yml` on its schedule and on manual
  dispatch on Railway (read-only), with a GitHub runner follow-up job that
  opens or updates one tracking issue (with an agent fix prompt) on failure and
  closes it on recovery. Ready pull requests run `Checks` plus any uncached
  `Script tests`, `Tests` shards, browser checks, and live-start checks in CI
  as the merge gate; draft pull requests run no CI. Pending evidence cannot
  pass.
- Assertion mutation checks whether the assertion can reject a wrong result.
  It is separate from historical base/head proof. Startup, setup, device, and
  assertion failures have different meanings and must not all count as
  reproduction. Native proof requires an actual app and device.
- Test data and cleanup stay run-scoped. No production resources, global
  database wipe, or private credentials on shared runners. The live start
  check retains its narrow nonproduction startup and connection contract.
- Shared policy and runner mechanics belong to the template. Application
  composition, provider captures, database provisioning, and native targets
  remain project-owned. Missing infrastructure blocks its required proof.

## Test and CI performance patterns

These patterns produced large test and CI speedups in Shadow and in this
template. Reuse them across projects when test suites or CI pipelines slow down.

- **Pool worker-private database instances from file-backed snapshots.** Write
  migrated snapshots once in `global-setup.ts` to temporary files instead of
  copying large snapshot buffers over worker IPC per file. Reuse 1 to 2
  worker-private PGlite instances per snapshot, reset `public` tables in about
  2 ms with `DISCARD ALL` plus golden-table and sequence restore, guard against
  DDL changes with a full schema fingerprint, and close each test handle on
  `destroy()`. In Shadow, this cut local `pnpm run test:app` from 53.3 s to
  21.0 s, or 19.0 s warm, and cut the slowest Vitest file from 38.9 s to 5.5 s.
- **Turn off Vitest per-file isolation when tests own their state.** Setting
  `isolate: false` with `restoreMocks: true` and `unstubGlobals: true` stops
  workers from re-importing application modules and recompiling WASM for every
  file. In Shadow, this cut local `pnpm run test:app` from 85.9 s to 53.3 s and
  cut average CI shard time from 96.6 s to 75.2 s.
- **Balance shards by setup weight and keep shard count modest.** Weight files
  by test count and `file.project.name === "application"`, and sort heaviest
  files first so shards finish together. Once per-file runtime is fast, fewer
  shards reduce repeated setup and runner queueing. Dropping from 5 shards to 3
  cut billed Railway shard compute from 483 s to 210 s, down 57%, and lowered
  template ready CI from 5m 52s to 1m 59s.
- **Run static browser specs in parallel and lock the backend port.** Split
  specs that render static routes into a `fullyParallel` project with
  `needsBackend: false`, abort `BACKEND_ORIGIN` requests so probes do not hit
  other workers, cap Chromium workers at 4, and serialize backend specs with a
  local TCP lock socket (`acquireBackendPortLock()`). In Shadow, this cut local
  `pnpm run test:browser` from 51.2 s to 23.1 s and CI browser runtime from
  134 s to 77 s.
- **Skip unchanged jobs with shared input hashes.** Hash the exact input files
  of `appTests`, `scriptTests`, `browser`, and `liveStart` in
  `scripts/ci-inputs.ts`, enforce the `appTests` exclusion list with
  `check:app-test-inputs`, and reuse the same hashes in both CI and local
  `pr:ready` loops. Docs, deploy, script, and UI-only pull requests then skip
  unaffected jobs locally and on runners.
- **Keep CI checks and pull request flow lean.** Run zero CI on draft pull
  requests, sign off local agent reviews so CI skips model runs, install
  Playwright without `--with-deps`, compile CSS directly through
  `@tailwindcss/vite` in `check:coss-css`, move heavy non-app script suites into
  path-filtered workflows, and run full black box E2E suites on a schedule.
- **Write fast integration tests.** Use fake timers instead of real sleeps,
  seed multi-record prerequisites through direct fixtures instead of serial
  request loops, avoid fresh database boots for non-mutating checks, and split
  oversized test files so workers stay balanced.

Combined in Shadow across about 1,500 tests, these changes cut full ready CI
from 7m 11s to 2m 03s, main branch push CI from 6m 20s to 1m 00s, local
`pnpm run test:app` from 100.3 s to 21.0 s, and local `pnpm run test:browser`
from 51.2 s to 23.1 s.
