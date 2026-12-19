# Project rules

The agent review adds these rules to the general rules in `prompt.md`.
[Agent review](../../docs/agents/agent-review.md) explains how to write a rule.
Delete a rule the project does not want.

### single-purpose

Resolution: fix-required

[Contributing](../../CONTRIBUTING.md) gives each pull request one purpose.
Compare the changes with `## Intent`. Report changes for a second purpose
that does not depend on the first, even if `## Intent` states it. Quote the
changed lines and explain why they belong in another pull request. Allow
prerequisites, fixes, tests and documentation that the change needs. Do not
report template syncs that change `template-version.json`.

Example: the intent is "Let people search saved pages offline", and the pull
request also changes the colors of the sign-in page.
