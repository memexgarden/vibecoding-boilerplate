---
name: remote-babysit-pr
description: Babysit a PR with remote deterministic checks and local agent review. Use for remote babysitting or when the repository mode is remote.
---

# Babysit a pull request with remote checks

Unless the person selected a mode, run `pnpm run pr:ready mode` and use the
skill it selects. Read [monitoring and review](../../../docs/agents/agent-scripts.md#monitor-a-pull-request).
Handle existing events first. Watch a ready request without changes.

With authorization, push the branch and open a draft. Run
`pnpm run pr:ship --remote`. For a new commit on a ready request, use
`pnpm run pr:push --remote`. This returns the request to draft during checks.
Exit 2 means wait for draft CI. Repeat the same command after CI passes or
after committing a fix. When either refuses or the sign-off fails, stop and
tell the person why. Do not mark the request ready or push another way
(`gh pr ready`, the GitHub page, `git push --no-verify`) unless the person
explicitly commands that action.

Verify findings before edits. Follow the [benchmark rules](../../../docs/agents/testing.md#rendering-benchmark).
Keep a draft on request by stopping before publication. Watch the latest ready
commit through the merge gate. Merge only on request.
