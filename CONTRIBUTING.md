# Contributing

## Pull requests

Give each pull request one purpose. Include the code, tests and documentation
that belong to that change. Open a separate pull request for unrelated work.
The agent review reports a second purpose with the rule `single-purpose` in
[the project rules](.agents/review/project-rules.md).

Use a title that describes the change. Under `## Intent`, explain what you
want to achieve. Include the reason for the change, if known.
For example, "Let people search downloaded pages without an internet connection."

If an agent did the work, use the original request and later corrections to
describe the agreed outcome. Leave out instructions about running tests or
opening a pull request.

Keep private details and secrets out of the description and commit messages.

Explain how you checked the change. If a fix in the pull request also applies
without the feature, identify its commit and any changes it needs.

## Commits

Use the [make-commits skill](.agents/skills/make-commits/SKILL.md).

## This guide in a project

A project made from the template owns this file and
`.agents/review/project-rules.md`. A sync does not change its copies. To put
more than one change in a pull request, follow
[Pull request intent](docs/agents/ci.md#pull-request-intent).
