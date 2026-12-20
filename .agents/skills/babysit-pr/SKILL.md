---
name: babysit-pr
description: Monitor a pull request, resolve valid findings and check failures, and follow it through the requested handoff or merge.
---

# Babysit a pull request

Read the root instructions for testing, review and publishing. Follow
[monitoring and review](../../../docs/agents/agent-scripts.md#monitor-a-pull-request).
Handle existing events first. Watch a ready request without changes.

Use the [publication steps](../modify-project/SKILL.md#publish-this-change)
through review and readiness. Run checks locally by default. Apply only
the additions or changes in the active project guides. Never infer the
check location from repository visibility.

Verify each finding against source. Commit in-scope fixes in the original
worktree and repeat the applicable checks and publication step for the new
head. Report refusals and preserve approvals. Watch the latest revision
through its merge gate. Merge or deploy only within the requested scope.
