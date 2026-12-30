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

In November 2026 the organization used its 2,000 free minutes in seven days.
The estimate was $15 per month on Railway and $50 to $80 on GitHub. Ubicloud and
Blacksmith required repository admin access and could see secrets. A similarly
priced VPS needed maintenance.

pnpm installs pinned Node with dependencies (~10s saved), and CI sets
`SKIP_INSTALL_SIMPLE_GIT_HOOKS=1`. Jobs without install use `actions/setup-node`
because runner Node can be too old for TypeScript. Caches saved no time. Install
only the needed browser without `--with-deps` (4s vs 21s of unused fonts).
`check:coss-css` uses `@tailwindcss/node` and `@tailwindcss/oxide` in
`client/build/utility-css.ts` without bundling JS or React Compiler.

### Job selection

Drafts without `remote-babysit` get lint on changed sources, formatting,
types, affected script tests, Effect and migration checks. These give
feedback only. Labeled drafts, ready
requests, queue groups and pushes to `main` run `ci.yml`. It runs `Checks`,
uncached tests and, on PRs, the [rendering benchmark](testing.md#rendering-benchmark).
On `ready_for_review`, a passing `Draft CI` for the exact merge commit covers
Checks and the benchmark. Require only "CI passed". It rejects unintended
skips, failures and cancellations. Reruns ignore markers and draft evidence.
Successful `main` pushes save all five markers. A new push cancels the older
run of a pull request, never a running one of `main`, so commits there keep a
complete result. If several pushes wait, GitHub tests only the newest.

`scripts/ci-inputs.ts` hashes Git entries with SHA-256. Extend `include` and
`exclude` in `scripts/ci-inputs.project.json`. `ci.yml` and `pnpm-lock.yaml` always count.

- Local `appTests` covers both Vitest projects. It omits tools, docs and
  UI the tests cannot load. `check:app-test-inputs` checks imports.
  In CI, `scripts/ci-suite-inputs.ts` splits `unit-passed-<hash>` from
  `ci-passed-<hash>`. Each covers its tests, referenced client test helpers
  and all shared or unclaimed inputs. List dynamically loaded files in
  `include.appTests` to keep them in both. Unit alone uses one runner.
  Other runs balance the selected tests across three shards.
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

### Merge queue

A pull request branch keeps its base when `main` moves, so GitHub's merge queue
tests each request merged with `main` and entries ahead of it on `merge_group`
without an agent review. A failed request leaves the queue; others continue.
Jobs with unchanged input hashes skip.

GitHub offers the queue for public organization repositories, and private ones
on Enterprise Cloud. Without it, the push to `main` tests the combination and
the [alert](#alert-for-failed-ci-on-the-default-branch) reports failures.

Every required check must report on the merged commit. `merge-queue.yml` gives
PR-only checks a skipped job, which GitHub counts as passed. Before requiring
another check, add `merge_group: { types: [checks_requested] }` to its workflow.

After both workflows reach `main`, an admin enables the queue:

```sh
ID=$(gh api repos/$R/rulesets --jq '.[] | select(.name == "Protect main") | .id')
gh api repos/$R/rulesets/$ID | jq '{name, target, enforcement, conditions,
  bypass_actors, rules: (.rules + [{type: "merge_queue", parameters: {
    merge_method: "MERGE", grouping_strategy: "ALLGREEN",
    min_entries_to_merge: 1, min_entries_to_merge_wait_minutes: 0,
    max_entries_to_merge: 5, max_entries_to_build: 5,
    check_response_timeout_minutes: 60}}])}' |
  gh api --method PUT repos/$R/rulesets/$ID --input -
```

Remove that rule to turn it off.

By default `pr:ship` and `pr:push` do not request a merge. To queue shipped PRs
automatically, set `{"mergeQueue": true}` in project-owned
`scripts/pr-ship.project.json`. After sign-off and readiness, both commands
request the merge with the person's `gh` login (replacing workflow requests),
enqueue when checks pass, and look 60 times, five seconds apart. Exit codes: `0`
queued, merged, no queue or no merge permission; `3` merge requested, but a
check or approval is missing or failed; `1` not queued, with the cause. Nothing
merges without a queue. `pnpm run pr:queue` runs only this step. It needs "Allow
auto-merge" in the GitHub settings.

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

Without the [merge queue](#merge-queue), two pull requests that pass alone can
break `main` together.
`main-ci-alert.yml` finds this fast: after each CI run, `workflow_run` starts
it, and `scripts/main-ci-alert.ts` posts to Slack when the run came from a
push to the default branch (`main` or `master`) and ended in `failure`. A
cancelled run sends nothing. The message has the commit title, the author, the attempt and links to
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

`pr:ready check` compares hashes with the merge base of `origin/main` and passes in
`.git/pr-ready.json`. Reuse unchanged jobs after commits or partial failures.
After a merge of `origin/main`, a job that passed runs again only when the
branch's own changes since that pass reach its inputs: its new commits and the
files of the merge that it changes too, such as a resolved conflict. A file
that only `main` changed does not count. An explicit rerun on a passing head
rechecks against the merge base.

- For changed script inputs, `ci:checks` includes
  [affected script tests](agent-scripts.md#local-checks-and-shipping).
  Otherwise `ci:checks:fast` skips script tests.
- Run `pnpm run test:app`, `pnpm run test:browser --forbid-only` and
  `pnpm run test:live-start` for their respective changed inputs. Install
  browsers with `test:browser:install` for Playwright or `test:e2e:install` for
  E2E.
- Run the [rendering benchmark](testing.md#rendering-benchmark) last.

To leave jobs to hosted CI, add `"hostedOnly": ["appTests", "browser",
"liveStart"]` (or some of them) to `scripts/ci-inputs.project.json`. Then
`pr:ready check`, `pr:ship` and `pr:push` never run those jobs. They report each
one as skipped (hosted only) and record no pass for it. Only hosted passes make
markers, so CI runs them on the ready pull request.

Local shipping checks affected scripts even when other jobs run only on GitHub.
Hosted CI runs the full script suite in three shards on a cache miss. Local
results never set a hosted marker.

When authorized, open a draft. `pnpm run pr:ship` fetches `origin/main` and
merges it only if the branch conflicts with it. With
[local checks](#draft-ci-or-local-checks), it runs the checks and
`pnpm run review:local` at the same time. Swamp `pr-ship` always uses local
checks and runs them first. Both reuse same-head passes. For the same PR and merge
base, edits to the title or description after a pass run automated text
checks only. Forks still require the reviewed text.
Report coverage and failure warnings without blocking. Shipping posts
[sign-off](agent-review.md#sign-off-of-a-local-review), pushes the checked
commit, waits for GitHub to reflect it and marks ready. Waiting for the draft
`ci.yml` synchronize run times out after 30 seconds with a warning. Publication
continues. CI still decides whether the branch can merge. Use `pnpm run pr:push`
for later ready updates.

With local checks on `pr:ship` and `pr:push`, only the missing steps run
(`pr:ready draft` always reruns both steps). A child process runs the
checks with output in `git rev-parse --git-path pr-ready-check.log`. Only
it writes `pr-ready.json` until it exits. Remote mode logs the project
check to `git rev-parse --git-path pr-ready-project.log`. The command prints
the last 80 lines on failure and the benchmark `REVIEW` lines on success.
If one step fails, the next run reuses the other step if it passed.
Each result belongs to the `HEAD` at which its step started. A commit or
an edit during the step records no pass for the new state and fails the step.
The sign-off and the push name the commit that passed. If `HEAD` moved before the
sign-off, the command stops. A later commit stays local.

A branch without a conflict keeps its base, so its review, checks and sign-off
stay valid when `main` moves. The [merge queue](#merge-queue) tests the
combination. When the change needs something new from `main`, run
`git merge origin/main` yourself. All worktrees of a clone share `origin/main`,
so a fetch in another one can add a conflict during a round. Then publication
stops before sign-off. The next run merges `main` and keeps the conflict for
you to resolve.

`pnpm run pr:ready evidence` (alias `browser`) uses read-only `gh` requests.
Local `HEAD` must match the open request. Among the latest ten `ci.yml` runs,
require successful `Browser tests and live start (<full source HEAD SHA>)` or a
skip backed by successful "CI passed" or earlier same-head success. Later
failures override passes. Missing, pending, failed, cancelled, unreadable, stale
or unverified evidence exits nonzero. `pr-ready.json` stores `head`,
`checks.evidence.sourceHead`, `runId` and `runUrl`. `report` queries GitHub
again.

Use `gh pr create --draft` or its equivalent. Push to `feature/*` unless
the person requests a push to main. Report a refusal by `pr:ship` or
`pr:push`. Only an explicit command for that action permits another ready
or push path. Never set `PR_READY_PUSH` manually or copy or post
`agent-review-local-pass` by hand. Only the shipping commands, `review:sign-off` or Swamp
`pr-ship` may sign off a passing local review for the current head.

### Draft CI or local checks

`pr:ship` and `pr:push` select where the checks run. `pnpm run pr:ready mode`
prints the choice.

- `remote`: the repository is public, `ci.yml` is active on GitHub and its
  `run-name` gives the title `Draft CI` to drafts labeled `remote-babysit`.
- `local`: every other case, also when a read from GitHub fails.

`--local` or `--remote` on either command overrides the choice.

In remote mode both commands review locally and check for conflicts before
`pr:push` returns a ready request to draft or either command labels or pushes.
`ci:local:project` runs alongside Draft CI. A local failure exits 1. Passes
belong to the commit. Review reuse also needs the same request and merge base.

If Draft CI is pending, exit code 2 means wait and repeat the same command.
Once "CI passed" succeeds for this commit, the command signs off and marks
the request ready in the same run. Ready CI remains the merge gate. See
[monitoring and review](agent-scripts.md#monitor-a-pull-request).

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
