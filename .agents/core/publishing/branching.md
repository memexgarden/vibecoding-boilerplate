# Branching

Use trunk-based development. A project that ships scheduled releases or
supports several versions can add release branches in its own
[project rules](../AGENTS.md#instruction-layers).

- `main` is the only long-lived branch. Keep every merge safe to ship.
- Keep branches small. Merge each branch as soon as it is complete and safe
  to ship. Then delete it. If a change will take more than a few days or
  touches code that others are changing, split it into smaller pieces. There
  is no fixed time limit. Each piece must work on its own and have its own
  tests.
- Hide an unfinished feature behind a flag that is off by default, or give
  users no way to reach it until the last piece merges. Remove the flag when
  the feature is live for everyone.
- To fix production, merge a fix or a revert into `main`. Do not create
  hotfix branches. Create release branches only if project rules add them.

For example, merge a statistics page in four pieces: a table that nothing
uses yet, the backend that fills it, the page behind a flag, and a change
that turns the flag on. If the live page causes a problem, turn the flag off
and keep the other pieces.
