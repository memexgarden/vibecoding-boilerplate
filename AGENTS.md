# Agent instructions

Before each task run `node scripts/instructions.mjs <areas>` from the
repository root. Read the listed files in order. With no arguments the
command lists all areas. Repeat when the checkout or task phase changes.

- Load `development testing` for changes, `review` before handoff,
  `testing review publishing deployment` for publication and `deployment`
  for installation. Include [database](docs/agents/database.md) for schema work.
- Shared rules apply first. Project guides add only differences. Personal
  preferences apply within those limits. Stop on missing configured guides.
  Keep private instructions and local paths out of public artifacts.
- Existing projects also load their older rules and approved decisions.
  Read and follow @docs/agents/project/rules.md and @docs/agents/project/reversals.md when those files exist.

## Sync source

For a project derived from this template, use **Sync template**. Read
`template` and `commit` from the base's `template-version.json` and track
the template's `main` branch. Use the [template procedure](.agents/core/sources/template.md).
Skip upstream checks when maintaining the template itself.

## Workflows

- For a new clone use `.agents/core/setup/start-project.md`. For updates
  follow [template sync](.agents/core/development/sync-source.md).
- To add a feature, follow [the change guide](.agents/core/development/change.md)
  and [Add a feature](.agents/core/development/add-feature.md).
- To fix a bug, follow [Fix a bug](.agents/core/development/fix-bug.md). Each fix
  of a functional bug keeps a regression test.
- Use [the change guide](.agents/core/development/change.md) for changes,
  standing instructions and publication. Start every new change or sync
  in a dedicated linked worktree. Resume that worktree for revisions.
  Preserve unrelated work. Questions alone permit read-only diagnosis.
- For pull requests load review and publishing. Use [PR monitoring](.agents/core/publishing/babysit-pr.md) to monitor a pull request.
- Read [instruction layers](.agents/core/AGENTS.md#instruction-layers) for project and personal settings.
  The Git option for private project instructions is `template.projectInstructions`.

## Feature implementation

Follow [the application wiring guide](.agents/core/development/feature-implementation.md)
for backend, client, integration and coverage requirements.
