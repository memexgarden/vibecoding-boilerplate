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

## Workflows

- Use `start-project` for a new project and `sync-template` for updates.
- Use [modify-project](.agents/skills/modify-project/SKILL.md) for changes,
  standing instructions and publication. Start every new change or sync
  in a dedicated linked worktree. Resume that worktree for revisions.
  Preserve unrelated work. Questions alone permit read-only diagnosis.
- Use [babysit-pr](.agents/skills/babysit-pr/SKILL.md) to monitor a pull request.
- Read [instruction layers](.agents/core/AGENTS.md#instruction-layers) for project and personal settings.
