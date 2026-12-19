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
after committing a fix. Stop on a failed sign-off. Never mark ready by hand.

Verify findings before edits. Follow the [benchmark rules](../../../docs/agents/ci.md#local-performance-benchmark).
Keep a draft on request by stopping before publication. Watch the latest ready
commit through the merge gate. Merge only on request.
