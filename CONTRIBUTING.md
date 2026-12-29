# Contributing

## Branches

`main` is the only long-lived branch, and every merge must be safe to ship.
Keep branches small and merge them as soon as they are complete. Split large
changes into pieces that each work on their own. Keep unfinished features
unreachable or behind a flag that is off by default. Fix production by
merging a fix or a revert into `main`. See
[branching](.agents/core/publishing/branching.md).

## Pull requests

Give each pull request one purpose, including its tests and documentation. Open
separate pull requests for unrelated changes. The
[review rules](.agents/review/project-rules.md) enforce `single-purpose`.

Describe the change in the title. Under `## Intent`, give the agreed outcome and
reason, if known. Include corrections to the request. Omit process instructions
and private details. Explain verification. For each fix that works without the
feature, give its commit and any changes needed to apply it.

## Commits

Follow [make-commits](.agents/core/publishing/make-commits.md). Keep secrets and
private details out of commits and pull requests.

## This guide in a project

Sync preserves this guide and the project review rules. To allow multiple
outcomes, see [Pull request intent](docs/agents/ci.md#pull-request-intent).

## Instruction layers

Say "make a change" to start a worktree and preview. Say "publish this
change" to verify, merge and deploy to your configured target. See
[the change guide](.agents/core/development/change.md).

See [instruction layers](.agents/core/AGENTS.md#instruction-layers) to add
project rules or personal preferences.
