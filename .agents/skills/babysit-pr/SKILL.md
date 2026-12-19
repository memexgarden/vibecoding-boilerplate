---
name: babysit-pr
description: Monitor a pull request through review and CI. Use when the user asks to monitor, watch, or babysit a PR.
---

# Babysit a pull request

## Local loop first

Each push to a ready pull request starts paid CI and agent review. Find
problems locally. Do not push while you loop. Push only heads that passed
every local check, and push as few times as possible.

Run `pnpm run pr:ready draft` in the checkout. It merges `origin/main`,
runs `review:local` and local CI checks, including app, browser and live
start tests when their inputs changed. It stops on the first failure without
pushing. Check the [rendering benchmark](../../../docs/agents/ci.md#rendering-benchmark)
at every head. Reuse its result or run the configured `pnpm run ci:local:project`.
Report each `REVIEW` line, also from the hosted job. Stop on invalid runs,
layout errors and missing or incompatible baselines. Skip only on operator
request and report it.

- Verify local findings against source. Fix real findings and merge or check
  failures, commit and repeat locally. Stop and ask the person when a
  finding is wrong, or when its rule permits approval and the text seems
  correct. CI fails on the same finding. After the owner approves, run
  `pnpm run review:approve <IDs>` and retry.
- Retry an incomplete review once. On another failure report output and
  stop. Never push to get a review from CI.
- Report missing or `unstable` black box coverage and open `black-box-failure`
  issues on `main` without blocking. For a rejected `legacy` entry, notify
  the person and follow `sync-template`.

## Ship

After local success and authorization, open a draft. Drafts skip CI and
review. Keep it in draft only on request. Run `pnpm run pr:ship` or
`swamp workflow run pr-ship` to merge, review, check, sign off, push and
mark ready. On failure repeat the local loop. Success prints the URL.

Passes at the same head are reusable. New or changed pull request text
requires review of description rules. New commits receive incremental
review. Only `pr:ship` and `pr:push` post the `agent-review-local-pass`
sign-off, after a real pass. A sign-off from a maintainer's `gh` login skips
CI models for that head unless the description changes. Script checks still
run. Never post or copy the marker by hand.

After a CI failure, fix through the local loop. Push new commits to a ready
pull request with `pnpm run pr:push`, not `git push`, so the sign-off exists
before CI starts. It refuses drafts and requires review of the current title
and description. Never bypass the hook with `--no-verify` or `PR_READY_PUSH`.

## Waiting

Use exactly one watcher for each pull request, never both kinds, and watch only pull requests
you work on. All watchers share one GitHub rate limit. Never poll or write
sleep loops. When an event needs no action, end the turn without a message.

### In T3 Code: `watch_pull_request`

Only the owning thread watches. Delegated children never watch. Handle
existing checks and comments first. Call `watch_pull_request` and end the
turn. Recheck the merge gate after alerts. Call `unwatch_pull_request`
before handoff, questions or stops. Merge and closure stop it automatically.

For "Stopped watching, could not read it", check
`gh api rate_limit --jq .resources.graphql`. Near zero, use one background
command to wait for reset before rewatching. Never rewatch in a tight loop.

### Everywhere else: `pr-wait`

Use the absolute path of `.agents/skills/babysit-pr/scripts/pr-wait`.

```bash
pr-wait <pr> [--repo owner/name] [--until ready|green|any-change]
```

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

## GitHub rate limits

`gh pr create`, `gh pr view` and `gh pr checks` use GraphQL. When GraphQL
runs out, the separate REST limit can still read
`gh api repos/<owner>/<repo>/pulls/<n>` and
`gh api repos/<owner>/<repo>/commits/<sha>/check-runs`.

## Reviews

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

## Base branch and merging

Track `main` and merge it when needed. `pr-wait` reports overlapping changes
and BEHIND or DIRTY. T3 reports conflicts only. Check BEHIND yourself before
you call the pull request ready. If another pull request makes this one
obsolete, stop watching, tell the person and ask before closing unless
closure was authorized.

Stop on successful `pr-wait` completion or a passing latest-head merge gate
in T3. Report readiness unless explicitly asked to merge. Immediately before
merging run `git fetch` and recheck. Never merge BEHIND, DIRTY or after
overlapping base changes since green. Repeat `pnpm run pr:ready draft`,
push after success and wait for green again.
