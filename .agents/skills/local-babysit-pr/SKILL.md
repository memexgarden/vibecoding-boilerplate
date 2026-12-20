---
name: local-babysit-pr
description: Babysit a PR with local deterministic checks and local agent review. Use for local babysitting or when the repository mode is local.
---

# Babysit a pull request with local checks

Unless the person selected a mode, run `pnpm run pr:ready mode` and use the
skill it selects. Read [monitoring and review](../../../docs/agents/agent-scripts.md#monitor-a-pull-request).
Handle existing events first. Watch a ready request without changes.

Run `pnpm run pr:ready draft` before the first push. Fix failures and commit.
Repeat until the checks and review pass. With authorization, open a draft.
Run `pnpm run pr:ship` to publish it. Use `pnpm run pr:push` for later fixes
to a ready request. Repeat the same command after each fix.
When either refuses, stop and tell the person why. Do not mark the request
ready or push another way (`gh pr ready`, the GitHub page,
`git push --no-verify`) unless the person explicitly commands that action.

Verify findings before edits. Follow the [benchmark rules](../../../docs/agents/testing.md#rendering-benchmark).
Keep a draft on request by stopping before publication. Watch the latest ready
commit through the merge gate. Merge only on request.
