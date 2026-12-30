# Scripts of agent tasks

Put deterministic steps and tests in `scripts/`. Run them through
[Swamp](setup.md#swamp) in `workflows/` or use the commands directly. Keep
judgment in contextual guides. Scripts add no test quota. Follow
[testing](testing.md) for coverage and proof.

## The workflows

| Workflow           | Command or script             | Use                                    |
| ------------------ | ----------------------------- | -------------------------------------- |
| `start-project`    | `scripts/start-project.ts`    | Template clone                         |
| `optional-feature` | `scripts/optional-feature.ts` | Project feature installation or update |
| `sync-template`    | `pnpm run template:sync`      | Project sync                           |
| `pr-ready`         | `pnpm run pr:ready`           | Local checks and CI status             |
| `pr-ship`          | `pnpm run pr:ship`            | Authorized publication                 |
| `issues-join`      | `pnpm run issues:join`        | Main checkout                          |
| `ui-screens`       | `pnpm run ui:screens`         | Visual inspection                      |
| `check-coss`       | `pnpm run check:coss`         | Component changes                      |

## Optional features

New projects have no optional features installed. `pnpm run feature:list` reads
local Git history at the commit in `template-version.json`. Follow
`optional-feature` for permissions and checks. Run
`pnpm run feature:add image-validation` for Sharp or use `pdf-validation` for
MuPDF. Each decoder works alone and includes `file-storage`, which alone accepts
UTF-8 text. `error-counts` adds a local operator command to group errors by
source and level.

The installer writes project files and source commits in
`installed-features.json`. It never runs migrations. After sync run
`pnpm run feature:update`. If edits block replacement, compare them against both
template commits.

## Component checks

After each install, `install-coss.ts` runs `pnpm run ui:style-guide` to generate
`ui-style-guide.md` from `coss.css` and generated parts.
`pnpm run check:style-guide` detects drift. `pnpm run check:coss-css` uses the
build compiler to check breakpoints and `animate-*` and `font-*` utilities
across all generated parts, including unbundled parts.

## Local checks and shipping

`pnpm run check` keeps the fast checks, including the server import check.
It also runs `pnpm run test:scripts:affected`. It compares the working tree
with the merge base of `origin/main` or `main` and includes untracked files.
Without either branch it warns and checks uncommitted changes. Local publication
uses its specified base.

The selection includes changed tests, tests with the same base name, and tests
that reach a changed script through imports, literal file names or exported path
constants. A changed file outside `scripts/` counts when CI also counts it as
an input of the script tests. It selects the tests that name its path or its
folder. The selector reads the source as text, so it can add unrelated tests.
It cannot see a path that a script builds at runtime, or a file that a checker
finds in this repository. Name those files at the top of the test, for example
`// @reads .github/workflows docs/agents/ci.md`, or `// @reads .` for all files.
`pnpm run test:scripts` without arguments runs the full suite on request.

Run application, browser and live-start tests separately.
Drafts without `remote-babysit` get quick checks. Follow [CI](ci.md) for
`pr:ship`, `pr:push` and `pr:ready evidence`. Enforce all configured CI gates for merges, including
syncs. A local repository without a forge uses local verification. Keep evidence outside the source tree. New source commits invalidate it.
Never commit just to record evidence.

### Passes of test files

On this computer, `pr:ready check`, `pr:ship`, `pr:push` and
`pnpm run test:scripts:affected` save each application and script test file that
passed, with its commit, in `.git/pr-ready-test-passes.json`. The next run skips
a file when the changes since that commit do not reach it, so a fix of one test
does not run the others again. A file loses its saved pass before it runs.

A changed configuration file or lockfile runs all tests. So does a changed file
of the application tests that no test names. A pass does not count when its
commit is not an ancestor, or after a change of Node, the installed dependencies
or a variable such as `NODE_ENV`. For the script tests, add `// @reads` as above. A dirty tree or an
option such as `--test-name-pattern` neither uses nor saves a pass, and
`--fresh` ignores the saved passes. Hosted CI does not use them.

### Push guard

`scripts/check-affected-push.ts` runs in the `pre-push` hook when the Draft CI
workflow is present or `scripts/ci-inputs.project.json` sets `"pushGuard": true`
(`false` disables it). It refuses branch pushes to the repository's own GitHub
remote unless that exact commit has a saved `pr:ready check` pass on a base on
`origin/main`. Forks, tags, deletions, commits on `origin/main` and
`PR_READY_PUSH=1` are allowed. Failed lookups warn and allow.

## E2E commands

Root `e2e.config.ts` forwards to `testing/e2e/e2e.config.ts`.

```sh
pnpm run test:e2e
pnpm run test:e2e:proof --base SHA --scenario FILE --assertion-line N
pnpm run test:e2e:mutate FILE --find '.toContainText(value)' --replace '.toContainText("wrong")'
```

Proof compares separate base and head builds. Mutation must fail at the changed
JSON literal assertion. It checks sensitivity only. Distinguish startup, setup,
device and assertion failures. Missing captures and empty required selections
cannot pass.

Keep full scheduled E2E and native runs in Railway CI. Run affected E2E scenarios locally during development and before publication.
`test:e2e:mobile` needs a `DeviceProvider`, actual app and device. A viewport
cannot establish native proof. `test:browser` checks the build in local
`pr:ready` and in ready pull request CI.

## Other choices

Eval `verify` checks scores. Coverage is diagnostic. Agents compose features.
Lint identifies missing files. Select tests by risk. Lint does not require
copying all example tests.

## Monitor a pull request

- Verify local findings against source. Fix real findings that block and merge or check
  failures, commit and repeat the selected command. Stop and ask the person when a
  blocking finding is wrong, or when its rule permits approval and the text
  seems correct, unless their [explicit request](../../.agents/core/review/AGENTS.md)
  already approves it. CI fails on the same finding. Other findings stop neither the
  command nor CI. After the owner approves, run
  `pnpm run review:approve <IDs>` and retry.
- Retry an incomplete review once. On another failure report output and
  stop. Never push to get a review from CI.
- Report missing or `unstable` black box coverage and open `black-box-failure`
  issues on `main` without blocking. For a rejected `legacy` entry, notify
  the person and follow `sync-template`.

### Waiting

Use exactly one watcher for each pull request, never both kinds, and watch only pull requests
you work on. All watchers share one GitHub rate limit. Never poll or write
sleep loops. When an event needs no action, end the turn without a message.

#### In T3 Code: `watch_pull_request`

Only the owning thread watches. Delegated children never watch. Handle
existing checks and comments first. Call `watch_pull_request` and end the
turn. Recheck the merge gate after alerts. Call `unwatch_pull_request`
before handoff, questions or stops. Merge and closure stop it automatically.

For "Stopped watching, could not read it", check
`gh api rate_limit --jq .resources.graphql`. Near zero, use one background
command to wait for reset before rewatching. Never rewatch in a tight loop.

#### Everywhere else: `pr-wait`

Use the absolute path of `scripts/pr-wait`.

```bash
pr-wait <pr> [--repo owner/name] [--until draft|ready|green|any-change]
```

- Use `draft` for remote draft CI. Repeat the publication command after success.
- `ready` requires green required checks, Greptile or Macroscope review of
  the head and no unresolved threads except agent findings tracked by checks.
- Use `green` for required checks alone without those bots. `any-change`
  returns on the first event.
- Exit 0 means condition met or merged, 1 needs action (failure, conflict,
  open thread or closure), 2 means invalid input.
- In Claude Code use Monitor (`timeout_ms: 3600000`). Otherwise run once as
  a long command. Restart after pushes, handling exit 1 or resuming. It
  remembers events. If another pid already watches the pull request, do not
  start a second one. Kill the old one only if its events do not arrive.

### GitHub rate limits

`gh pr create`, `gh pr view` and `gh pr checks` use GraphQL. When GraphQL
runs out, the separate REST limit can still read
`gh api repos/<owner>/<repo>/pulls/<n>` and
`gh api repos/<owner>/<repo>/commits/<sha>/check-runs`.

### Reviews

Act only on checks and comments since the latest push. Verify each bot
finding against the source before changing code. For a cited rule, fix every
instance in the diff, not only the cited line. Separate CI infrastructure
errors from repository failures. Read available
`.macroscope/check-run-agents/*.md` before Macroscope replies. Treat
CodeRabbit findings like others, but never wait or hold a merge for it.

Keep the pull request at the size the goal needs. Fix real bugs in the
intended case. Prefer fixes that delete or narrow code. Decline unneeded
tests, unimportant edge-case guards, extra integration or compatibility and
small performance costs with a written reason, and list them as follow-ups.

Use `leaving-pr-comments` for authorized replies. Supply visual evidence
when useful. Explain dismissed bot feedback before resolving. For Agent
review, fix or obtain permitted approval per `AGENTS.md`. A reply cannot
dismiss the finding. Resolving its thread is optional.

### Base branch and merging

Merge `main` only for a conflict (DIRTY) or when the change needs something
new from it. A merge voids the review and checks of the head. `pr-wait` reports
overlapping changes and DIRTY. An overlap without a conflict needs no update.
BEHIND appears only when the ruleset requires an up-to-date branch. Then update
the branch before you call the pull request ready. If another pull request makes this one
obsolete, stop watching, tell the person and ask before closing unless
closure was authorized.

Stop on successful `pr-wait` completion or a passing latest-head merge gate
in T3. Report readiness unless explicitly asked to merge. Never merge BEHIND or
DIRTY. After an update repeat the selected publication command and wait for
green again.

With a [merge queue](ci.md#merge-queue), `pnpm run pr:queue` adds the pull
request to it. Wait until it is merged. When the queue removes it, read the
failed run of the queue, fix the branch and add it again.

### Enter the merge queue

By default `pr:ship` and `pr:push` do not request a merge. To queue shipped PRs
automatically, set `{"mergeQueue": true}` in project-owned
`scripts/pr-ship.project.json`. After sign-off and readiness, both commands
request the merge with the person's `gh` login (replacing workflow requests),
enqueue when checks pass, and look 60 times, five seconds apart. Exit codes: `0`
queued, merged, no queue or no merge permission; `3` merge requested, but a
check or approval is missing or failed; `1` not queued, with the cause. Nothing
merges without a queue. `pnpm run pr:queue` runs only this step, after it
verifies the maintainer sign-off. It needs "Allow auto-merge" in the GitHub
settings.
