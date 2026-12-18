# Project rules

The agent review adds these rules to the general rules in `prompt.md`.
[Agent review](../../docs/agents/agent-review.md) says how to write a rule.
Delete a rule when the project does not want it.

### single-purpose

Resolution: fix-required

[Contributing](../../CONTRIBUTING.md) gives each pull request one purpose.
Compare the changes with the `## Intent` section of the description. Report
changes that serve a second purpose, which does not depend on the first one.
This includes a second outcome that the intent states. Allow prerequisites,
tests, documentation and fixes that the requested change needs. A template
sync, which changes `template-version.json`, can bring several features into a
project, so do not report it. Quote the changed lines of the second purpose,
and say why they belong in another pull request.

Example: the intent is "Let people search saved pages offline", and the pull
request also changes the colors of the sign-in page.
