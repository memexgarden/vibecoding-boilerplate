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
GitHub. This includes review models and verdicts, file protection, black box
reports and failure notifications. Read-only review planning and black box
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
three application shards and `Browser tests and live start`. Pull requests also
run the [`Rendering benchmark`](#rendering-benchmark). "CI passed" rejects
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

The rendering benchmark uses no marker and no `scripts/ci-inputs.ts` list. The
project's registration owns its rendering inputs, and the job runs when one of
them changed since the merge base, as `pr:ship` does on the author's computer.

### Black box workflows

Pull requests get no black box coverage comment. `pnpm run check` and the
`Checks` job of `ci.yml` run `check:black-box-coverage`.

Project-owned `black-box-schedule.yml` calls `black-box-suite.yml` at 00:00 UTC
daily (Monday and Thursday in the template) or via `workflow_dispatch` with
optional `scenario`. Edit cron or delete the caller. The caller grants
`contents: read`, `issues: write` and `actions: read` and passes the named
secret `BLACK_BOX_WEBHOOK_URL`, because the suite cannot grant itself more
access. Never use `secrets: inherit`. Only the suite declares concurrency to
prevent deadlock. Runner priority is `BLACK_BOX_RUNNER`, `CI_RUNNER`, then
`ubuntu-latest`.

`pnpm run test:e2e` uses one worker, a temporary directory per run and
process-group cleanup on cancellation. Even on failure, upload
`testing/e2e/.artifacts/` with report, metadata and `ci-revision.json` before
cleanup. Names include source SHA, run and attempt. Retain seven days. Remove
temporary files and local evidence after upload. On scheduled failures on
`main`, `notify` uses `issues: write` to open or update one `black-box-failure`
issue with artifacts and a fix prompt. A pass closes it.

After each full run on `main`, the `report` job runs
`scripts/black-box-report.ts` on GitHub's runner. It writes a formatted job
summary and compares the run with the previous full run. `actions: read` finds
the `black-box-report` artifact of the latest older run on `main`, so a rerun
never compares with a newer run. A failed lookup shows as a failed step and the
summary says that it has no previous report. The job uploads the new
`current.json` under that name, also after a failed Slack message, and keeps it
30 days, so a weekly schedule still finds it. A failure of this job does not
stop the failure issue update.

Only scheduled full runs send the summary to Slack. All projects send to one
shared channel. Set the incoming webhook URL as the secret
`BLACK_BOX_WEBHOOK_URL`. An organization secret serves all repositories, but
GitHub Free gives organization secrets to public repositories only. Private
repositories on that plan need a repository secret. Without the secret the job
writes the summary and sends nothing. Pull request workflows never receive the
secret.

### Alert for failed CI on the default branch

When a ruleset does not require a branch to include the latest `main` before
it merges, two pull requests that pass alone can break `main` together.
`main-ci-alert.yml` finds this fast: after each CI run, `workflow_run` starts
it, and `scripts/main-ci-alert.ts` posts to Slack when the run came from a
push to the default branch (`main` or `master`) and ended in `failure`. A
cancelled run sends nothing, because the run of the later push tests the same
code. The message has the commit title, the author, the attempt and links to
the run and the commit. Commit text goes to Slack only as `plain_text`, so a
commit cannot mention a channel or a person.

`ci.yml` reads no secret, because pull requests run it, and
`pr-ready-ci.test.ts` makes sure of this. So the alert is a separate workflow.
`workflow_run` runs it from the default branch and it checks out no code of
the CI run.

Setup, once for all repositories of the organization:

1. Create a Slack app from a manifest with the bot scope `incoming-webhook`.
   A manifest cannot turn on incoming webhooks, so turn them on in the app
   settings. Then add a webhook for `#main-branch-ci-alerts`. Slack binds each
   webhook URL to the one channel picked there.
2. Add the URL as the organization secret `MAIN_CI_WEBHOOK_URL` with access
   for all repositories. The same plan limit applies as for
   `BLACK_BOX_WEBHOOK_URL`. A repository outside the organization sets a
   repository secret with that name.

Without the secret, the job logs one line and passes.

### Repository activity in Slack

`repo-activity.yml` runs `scripts/repo-activity.ts`, which posts to the Slack
channel of the repository for these events only:

- A pull request opens, also as a draft, or reopens.
- A pull request closes. The message tells a merge from a close without a
  merge.
- A release is published.

The workflow uses `pull_request_target`, so a pull request from a fork also
gets a message. That event gives the job the secret, so the job checks out
only `scripts` and `.nvmrc` from the default branch. It never checks out the
code of the pull request or the release tag. The script reads the standard
`GITHUB_EVENT_NAME` and `GITHUB_EVENT_PATH`.

Create a separate Slack app for each repository with the `incoming-webhook`
bot scope. Enable incoming webhooks and select the project's activity
channel. Save the URL in that repository's Actions secret
`SLACK_REPO_ACTIVITY_WEBHOOK_URL`. Without the secret, the job logs one
line and passes.

## Draft publication and readiness

`pnpm run check` runs `ci:checks` during development and sync. Use
`pnpm run pr:ready draft` for local preparation or `report-local` after merge,
review and checks. `draft` runs the checks and `review:local` at the same time.
Fix failures locally to avoid repeated paid runs on ready pushes.

`pr:ready check` compares hashes with `origin/main` and passes in
`.git/pr-ready.json`. Reuse unchanged jobs after commits or partial failures.
After a merge of `origin/main`, a job that passed runs again only when the
branch's own changes since that pass reach its inputs: its new commits and the
files of the merge that it changes too, such as a resolved conflict. A file
that only `main` changed does not count. An explicit rerun on a passing head
rechecks against `origin/main`.

- Run `pnpm run ci:checks` for changed script inputs, otherwise
  `pnpm run ci:checks:fast` (includes `check:server-imports` and
  `check:app-test-inputs`).
- Run `pnpm run test:app`, `pnpm run test:browser --forbid-only` and
  `pnpm run test:live-start` for their respective changed inputs. Install
  browsers with `test:browser:install` for Playwright or `test:e2e:install` for
  E2E.
- Run the [rendering benchmark](#rendering-benchmark) last.

When authorized, open a draft. `pnpm run pr:ship` merges `origin/main`, then
runs the checks and `pnpm run review:local` at the same time. Swamp `pr-ship`
runs the checks first. Both reuse same-head passes. Review also requires
matching request number, title and description.
Report coverage and failure warnings without blocking. Shipping posts
[sign-off](agent-review.md#sign-off-of-a-local-review), pushes `HEAD`, waits for
GitHub to reflect it and marks ready. Waiting for the draft `ci.yml` synchronize
run times out after 30 seconds with a warning. Publication continues. CI still
decides whether the branch can merge. Use `pnpm run pr:push` for later ready
updates.

Without `--remote`, `pr:ship` and `pr:push` run the review and the checks at
the same time when neither has a pass at `HEAD`, and `draft` always does. A
round takes about as long as the slower one. Otherwise only the missing one
runs. A child process runs the
checks with output in `git rev-parse --git-path pr-ready-check.log`, and only
it writes `pr-ready.json` until it exits. On failure the command prints the
last 80 lines of the log, on success the benchmark `REVIEW` lines. A failure of
one part keeps the pass of the other, so the next run repeats only the failed
part. Each result belongs to the `HEAD` at which its step started. A commit or
an edit during the step records no pass for the new state and fails the step.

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

## Rendering benchmark

A project opts in with `testing/performance.project.mjs`. Without that file the
project has no performance checks and needs no setting or skip reason. The
template benchmarks its component gallery from `testing/performance.template.mjs`.
That file and its baseline are template-only, so no project receives them.

`testing/performance/` is the runner. Do not change it in a project. It starts
the app, opens five fresh browser contexts per width (1280 and 390 px), blocks
other origins, counts React and browser work in each phase (open, expand,
collapse, scroll, return), checks the samples and compares medians with the
baseline. The default export of the registration gives:

- `dataset` and `journeyVersion`. Change them when the data or the journey
  changes.
- `automatic.local` and `automatic.hosted`. Each turns on one automatic check.
- `paths.include` and `paths.exclude`: the rendering inputs as Git pathspecs.
  Include UI, styles, frontend logic, shared components, rendering dependencies,
  build configuration and benchmark data. Leave out backend-only code,
  migrations, documents and unrelated tests and tools. The registration, its
  baseline and the runner are always inputs.
- `metrics`: the work counts to compare, and `threshold` (0.2 for 20%).
- `probe.rows` and `probe.rowKey`: the list rows and the attribute that
  identifies a row.
- `chromium()`: the Playwright Chromium of the project.
- `start()`: builds and starts the app, and returns `{ origin, stop }`.
- `journey({ page, origin, width, phase, afterPaint })`: runs each phase in
  `phase(name, interact)`, checks the layout and returns `{ target }`, the
  element that each run acts on. `interact` can return `{ timings }`.

Import heavy modules inside the functions. The hosted plan step loads the
registration without installed dependencies.

### Commands

- `pnpm run ci:local:project` is the automatic local check. `pr:ready`,
  `pr:ship` and `pr:push` run it last. It runs only when `automatic.local` is
  on and a rendering input changed since the merge base with the default
  branch. It reuses `.cache/render-benchmark/passed.json` while the inputs are
  the same, also across commits that change no input.
- The `Rendering benchmark` job of `ci.yml` is the automatic hosted check. It
  uses the same selection against the base branch of the pull request.
- `pnpm run benchmark` runs and compares now.
- `pnpm run benchmark:update` runs and writes the baseline.

Install Chromium with `pnpm run test:browser:install` first.

### Baseline

The registration's baseline (`testing/performance.project.baseline.json`) is a
committed file. It records the medians of the compared counts and the
compatibility values: dataset, journey version, browser version, widths,
repeats, phases and metrics. No normal run and no merge writes it. Update it
only for a reviewed performance change, a new dataset or journey, or a browser
update that makes it incompatible. Commit the update with the reason.

A missing or incompatible baseline, an invalid or incomplete run and a layout
error fail the check. Compare only counts that repeat on one machine, such as
React commits, mounts, updates and unmounts, row measurements and remounts,
layouts and style recalculations. Timings, paints and frames are diagnostics
in the evidence. Before a project turns on hosted runs, check that the hosted
runner gives the same counts as the machine that wrote the baseline.

A median above the threshold, or new work where the baseline has zero, prints
a `REVIEW` line. The flag does not fail the check and needs no approval. An
agent reports each `REVIEW` line to the person in the conversation. Only on
operator request, set `RENDER_BENCHMARK=skip` and `RENDER_SKIP_REASON` for one
automatic command. A skip records no pass.

The gallery build enables `/components` with `BUILD_COMPONENT_GALLERY=1`.
Never deploy this setting.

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
