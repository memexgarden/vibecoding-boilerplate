# CI

## Pull request intent

In GitHub Settings, General, Pull Requests, allow only merge commits. Disable
squash and rebase. Choose "Pull request title and description" so
[sync](sync.md) retains intent and groups individual commits by pull request.

Once `pr-intent.yml` reaches the default branch, require "PR intent" in the
[branch ruleset](agent-review.md). The default branch script treats descriptions
as data. It requires text under `## Intent` on open, edit, reopen and readiness.
Drafts, Renovate and Dependabot skip it. Agent review compares intent with
changes.

To allow several purposes, remove `single-purpose` from project-owned
`.agents/review/project-rules.md` and update `CONTRIBUTING.md`. List outcomes
under one `## Intent` before the next heading. Keep independent commits per
`make-commits`. Optional `gh variable set PR_INTENT --body off` skips the job
and satisfies required status. Agents still read intent.

## Runners

`ci.yml` and `start-project.yml` default to GitHub. Private memexgarden
repositories can use [Railway](https://github.com/memexgarden/ci-runner) to
reduce cost and administration. Set `gh variable set CI_RUNNER --body railway`
or restore GitHub with `gh variable delete CI_RUNNER`. Public repositories
cannot use that group and would wait indefinitely. They can use GitHub runners
for free.

Railway jobs share disk. Keep **all jobs with secrets or write tokens** on
GitHub. This includes review models and verdicts, file protection, coverage
comments and failure notifications. Read-only review planning and black box
tests can use `vars.CI_RUNNER`.

## Decisions

In November 2026 the organization used its 2,000 free minutes in seven days. The
team estimated $15 per month on Railway and $50 to $80 on GitHub. Ubicloud and
Blacksmith required repository admin access and could see secrets. A similarly
priced VPS needed maintenance.

pnpm installs pinned Node with project dependencies, saving about 10 seconds.
Jobs without project installation (review and file protection) use
`actions/setup-node` because the default runner version can be too old for
TypeScript. Dependency and browser caches saved no time. Install only the
required browser, without `--with-deps`. That option spent 21 seconds installing
unused fonts. Downloading the browser took four seconds, about as long as cache
restore. `check:coss-css` uses `@tailwindcss/node` and `@tailwindcss/oxide` in
`client/build/utility-css.ts` without bundling JavaScript or running React
Compiler.

### Job selection

Only drafts labeled `remote-babysit` run `ci.yml`. File protection has its own policy. Ready requests and
`main` pushes run `Checks` (`ci:checks:fast`), plus uncached `Script tests`,
three application shards and `Browser tests and live start`. "CI passed" rejects
unintended skips, failures and cancellations. Require only "CI passed" from
`ci.yml`. Other jobs can skip. Second attempts ignore all markers. Successful
`main` pushes save all four.

The dependency-free `scripts/ci-inputs.ts` hashes Git entries with SHA-256 for
CI and local checks. `plan` needs only pinned Node. Extend per-job `include` and
`exclude` lists in `scripts/ci-inputs.project.json`. Required workflows and
lockfiles always count.

- `appTests` (`ci-passed-<hash>`) excludes non-workspace Markdown, tool
  directories, Playwright specs, screens and client source TSX/CSS except test
  TSX and six runtime UI files. `check:app-test-inputs` rejects excluded
  transitive Vitest imports. Three shards balance test count and setup cost,
  heaviest first. No coverage quota applies.
- `scriptTests` (`scripts-passed-<hash>`) excludes feature source, E2E scenarios
  and page objects. It retains server core and AI, client core tests and coss
  CSS.
- `browser` (`browser-passed-<hash>`) includes all workspaces except client
  Vitest files, plus shared workflows and toolchain.
- `liveStart` (`live-start-passed-<hash>`) includes server, common, shared
  workflows and toolchain, `.env.example`, `scripts/check-live-start.ts` and
  `scripts/dev-database.ts`.

Browser and startup checks share one merge checkout. Skip
`test:browser --forbid-only` only on `browser-passed` and `test:live-start` only
on `live-start-passed`. Manual reruns can leave stale markers. On a marker hit,
`plan` checks the latest non-skipped combined job for `head.sha` via the
read-only Actions API. A failed rerun or API error prevents reuse.

### Black box workflows

The read-only `analyze` job in `black-box-coverage.yml` runs trusted base
scripts on the configured runner (`vars.CI_RUNNER` or `ubuntu-latest`). A GitHub
job with `pull-requests: write` updates one comment. Missing features trigger
caution and unstable workflows trigger warnings. Only invalid manifests fail the
check.

Project-owned `black-box-schedule.yml` calls `black-box-suite.yml` at 00:00 UTC
daily (Monday and Thursday in the template) or via `workflow_dispatch` with
optional `scenario`. Edit cron or delete the caller. Grant `contents: read` and
`issues: write` in the caller because the suite cannot grant itself more access.
Only the suite declares concurrency to prevent deadlock. Runner priority is
`BLACK_BOX_RUNNER`, `CI_RUNNER`, then `ubuntu-latest`.

`pnpm run test:e2e` uses one worker, a temporary directory per run and
process-group cleanup on cancellation. Even on failure, upload
`testing/e2e/.artifacts/` with report, metadata and `ci-revision.json` before
cleanup. Names include source SHA, run and attempt. Retain seven days. Remove
temporary files and local evidence after upload. On scheduled failures on
`main`, `notify` uses `issues: write` to open or update one `black-box-failure`
issue with artifacts and a fix prompt. A pass closes it.

## Draft publication and readiness

`pnpm run check` runs `ci:checks` during development and sync. Use
`pnpm run pr:ready draft` for local preparation or `report-local` after merge,
review and checks. `draft` runs checks before `review:local`. Fix failures
locally to avoid repeated paid runs on ready pushes.

`pr:ready check` compares hashes with `origin/main` and passes in
`.git/pr-ready.json`. Reuse unchanged jobs after commits or partial failures. An
explicit rerun on a passing head rechecks against `origin/main`.

- Run `pnpm run ci:checks` for changed script inputs, otherwise
  `pnpm run ci:checks:fast` (includes `check:server-imports` and
  `check:app-test-inputs`).
- Run `pnpm run test:app`, `pnpm run test:browser --forbid-only` and
  `pnpm run test:live-start` for their respective changed inputs. Install
  browsers with `test:browser:install` for Playwright or `test:e2e:install` for
  E2E.
- Run the [benchmark](#local-performance-benchmark) last.

When authorized, open a draft. `pnpm run pr:ship` or Swamp `pr-ship` merges
`origin/main`, runs checks before `pnpm run review:local` and reuses same-head
passes. Review also requires matching request number, title and description.
Report coverage and failure warnings without blocking. Shipping posts
[sign-off](agent-review.md#sign-off-of-a-local-review), pushes `HEAD`, waits for
GitHub to reflect it and marks ready. Waiting for the draft `ci.yml` synchronize
run times out after 30 seconds with a warning. Publication continues. CI still
decides whether the branch can merge. Use `pnpm run pr:push` for later ready
updates.

`pnpm run pr:ready evidence` (alias `browser`) uses read-only `gh` requests.
Local `HEAD` must match the open request. Among the latest ten `ci.yml` runs,
require successful `Browser tests and live start (<full source HEAD SHA>)` or a
skip backed by successful "CI passed" or earlier same-head success. Later
failures override passes. Missing, pending, failed, cancelled, unreadable, stale
or unverified evidence exits nonzero. `pr-ready.json` stores `head`,
`checks.evidence.sourceHead`, `runId` and `runUrl`. `report` queries GitHub
again.

### Remote babysitting

`pnpm run pr:ready mode` selects remote for public repositories and local
otherwise. An explicit choice takes precedence. The publication commands
default to local for callers outside these skills.

Run `pnpm run pr:ship --remote` on an open draft. For a new commit on a
ready request, `pnpm run pr:push --remote` first converts it to a draft.
The command creates and applies the `remote-babysit` label if necessary
and pushes new commits. Exit 2 means wait for CI and repeat the command.
Exit 1 means check the failure. Fix the cause and commit before retrying.

The latest CI run for the draft commit must have a successful "CI passed"
job. The command runs the project benchmark and local review, checks CI
again and posts the review sign-off before marking ready. Ready CI remains
the merge gate. Follow [monitoring and review](agent-scripts.md#monitor-a-pull-request).

### Focused regression proof

Once `e2e-proof.yml` reaches the default branch, dispatch on the published fix.
Only the selected case runs at that revision. Local equivalents are
`test:e2e:proof` and `test:e2e:mutate`.

```sh
gh workflow run e2e-proof.yml --ref FIX_BRANCH \
  -f base=FULL_BUGGY_SHA -f scenario=testing/e2e/scenarios/CASE.e2e.ts \
  -f assertion_line=LINE -f find='.toContainText(value)' \
  -f replace='.toContainText("wrong")'
```

Both historical proof and mutation must pass. Missing assertions, empty
selections and startup or setup failures block proof. Generic baselines cannot
establish reproduction. The job uses quoted environment inputs and no private
credentials. Artifacts retain base, head, assertion and mutation results for
seven days. Pull request events still need independent browser and live-start
evidence from `ci.yml`.

## Local performance benchmark

Install Chromium with `pnpm run test:browser:install`. Preparation, shipping and
ready pushes end with `pnpm run ci:local:project`. For fresh measurements run
`pnpm run benchmark:render`.

The web test build with an isolated database enables `/components` with
`BUILD_COMPONENT_GALLERY=1`. Never deploy this setting. Vite normally rejects
gallery modules. Loopback tests block external HTTP. Five fresh contexts per
width (1280 and 390 px) toggle a retained panel and scroll away and back.

Customize `testing/performance.project.mjs` only. Keep the
`testing/performance/` runner unchanged. Use fixed local data, unique accessible
list labels, a collapsed panel below the fold, an `aria-expanded` button and a
following row. Change the dataset key with data.

The first valid run sets a machine, browser and scenario baseline.
`.cache/render-benchmark/passed.json` records medians and ranges for paint times
from navigation and response end, drawn and long frames, React commits, mounts,
updates, row measurements and layout per phase. Review median increases above
20% or new work from zero. Invalid samples, overlap and stale gaps fail. Reuse
requires matching inputs and commit. Only on operator request, set
`RENDER_BENCHMARK=skip` and `RENDER_SKIP_REASON` for one command. Skips record
no pass.

## Project adapters

Before enabling
[isolated Railway Supabase](https://railway.com/guides/supabase), verify
required services including Edge Functions. Shared runners lack
Docker-in-Docker. Separate Railway services remain possible. These optional
adapters do not block template jobs without secrets. Keep credentialed
provisioning and cleanup on trusted hosts. Do not deploy or provision during
adoption. Native jobs require real trusted devices or hosts.

## Checks with a baseline

Local and CI checks reject new exceptions in `scripts/baselines/`. Tighten
baselines when exceptions disappear.

- `react-compiler.json` tracks skipped components and hooks across client and
  common source, including unimported files and `"use no memo"`. The build
  checks imported code only. `check:react-compiler` reports reasons for skips
  across all source. Fix them to prevent subtree renders and hidden stale reads.
  This check found 196 skips in Memex. Only after a person approves a skip, run
  `pnpm run check:react-compiler --update` and commit.
- `file-size.json` records exceptions to the
  [20,000-byte limit](setup.md#the-pre-commit-hook). `check:file-size` catches
  commits made on GitHub, in clones without hooks or with `--no-verify`.
  Existing exceptions cannot grow. Large files consume agent context and hide
  dependencies. `pnpm run check:file-size --update` only reduces allowances.
  Only a person can authorize `--update --accept-growth` for new or larger
  entries.
