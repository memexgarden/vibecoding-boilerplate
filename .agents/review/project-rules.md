# Project rules

The agent review adds these rules to the general rules in `prompt.md`.
[Agent review](../../docs/agents/agent-review.md) explains how to write a rule.
Delete a rule the project does not want.

### single-purpose

Resolution: fix-required

[Contributing](../../CONTRIBUTING.md) treats all outcomes listed under
`## Intent` as one agreed scope. Allow independent changes within that scope,
including their prerequisites, fixes, tests and documentation. Report only
work outside all listed outcomes. Quote the changed lines and explain why
they do not support any outcome. Skip template syncs that change
`template-version.json`.

Example: If the intent lists only offline search, report a change to sign-in
colors. If the intent lists both, allow both.
