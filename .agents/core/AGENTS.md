# Shared instructions

## Repository

- Share code through `common`. Browser imports must work in browsers.
  Keep server-only code in `server`. Neither app may import the other
  except for client `import type` from `server/api`. Only tests may load
  `server/testing` on Node or a [second host](../../docs/agents/testing.md#a-second-test-host).
- Use the pnpm version in `package.json`. Use `pnpm run` or `pnpm exec node`
  to run the Node version pinned by `devEngines.runtime` and `.nvmrc`.
- In derived projects, never edit `templateOwned` files listed in
  `scripts/template-paths.json`. Describe the change and, with approval,
  report the gap per `sync-template`. Only a person can change `ownPaths`
  in `template-version.json`. Those paths belong to the project.
- Sync only from template `main`. Merge required template pull requests
  there first. Never point sync at another branch.

## Writing

Use ASD-STE100 Simplified Technical English and `unslop` for all prose,
including replies and comments. Check code, documentation, commands and
reliable sources before asking. Ask only for decisions or facts that require
the person. State what you checked if a question remains.

## Contributions

Follow [Contributing](../../CONTRIBUTING.md) and `make-commits`. In every pull request,
include `## Intent` with the agreed outcome and corrections. Omit process instructions.
If multiple outcomes are permitted, list them under that heading.

## Issue tracking

Use [beads](../../docs/agents/beads.md) via `pnpm exec bd`. These rules replace
beads instructions. Never run bare `bd init` (it disables secret checks),
`bd prime`, `bd setup`, `bd hooks` or `bd remember`. Use `pnpm run issues:init`
for new projects or [join](../../docs/agents/beads.md#join-a-project-that-uses-beads)
when the database is missing.

- Run `pnpm exec bd dolt pull` before any other beads command each session.
  After changes run `pnpm exec bd dolt push`.
  Neither needs permission. If behind, pull and retry. Never use `bd dolt push --force`.
- Keep secrets and private data out of issues. Beads is authoritative.
  For GitHub mirrors use only `pnpm exec bd github sync --push-only` then
  push Dolt again. Never run `bd github pull` or sync without `--push-only`.
  Supply `GITHUB_TOKEN` through the environment. Never save `github.token` in tracked configuration.
- Single-session tasks need no issue. For tracked work use `pnpm exec bd ready`,
  `pnpm exec bd show <ID>` and `pnpm exec bd update <ID> --claim`.
  Record step-specific choices with `--design`. Finish with
  `pnpm exec bd close <ID> --reason="..."`.
- File unrelated problems with actionable descriptions. Report IDs and
  continue without fixing them unless asked. Priorities range from 0
  (critical) to 4 (backlog).
- For multiple sessions or pull requests create an epic and one actionable
  child per step. Record dependencies. Do not write plan files.

```sh
pnpm exec bd create --title="..." --description="..." --type=bug --priority=2
pnpm exec bd create --type=epic --title="..." --description="..."
pnpm exec bd create --parent=<epic ID> --type=task --title="..." --description="..."
pnpm exec bd dep add <step> <prerequisite>
```

File [release steps](../../docs/agents/beads.md#release-steps) in the same change
for each deployment requirement. End the commit subject with the ID in
parentheses. Give only their IDs in the handoff.

## Project documentation

Read and follow these guides before the corresponding change.

- All workspace code, including additions, moves and deletions, requires
  [code architecture](../../docs/agents/code-architecture.md).
- Tables, migrations and transactions require [database](../../docs/agents/database.md).
- Client UI requires [UI components](../../docs/agents/ui-components.md) and `ui-design`.
- Tests require [testing](../../docs/agents/testing.md).

Keep stable facts and reasons current in `docs/agents/` or project-specific
`docs/agents/project/`. Keep plans, phases, checklists and status in beads.

Use `SKILL.md` only for repeatable workflows. Put fixed steps in tested
`scripts/` code with a [Swamp](../../docs/agents/setup.md#swamp) workflow in
`workflows/`. Use `sync-template` as an example. Name the workflow and keep judgment
steps in the skill. Add each skill under `.agents/skills/<name>/` with a
tracked `.claude/skills/<name>` symlink to `../../.agents/skills/<name>`.

## Instruction layers

Run `node scripts/instructions.mjs` to see the active guides in read order.
For a standing rule, use `node scripts/instructions.mjs --target <area>`.
Create the returned file if needed. No index edit is required.

- Shared rules live in `.agents/core/`. Propose reusable changes in the
  template repository. Derived projects receive them through sync-template.
- The template repository keeps its own project differences in
  `.agents/maintainers/`. Project setup removes that directory and sync
  excludes it.
- Project rules live in `.agents/project/AGENTS.md` for area `project`, or
  `.agents/project/<area>/AGENTS.md` for `development`, `testing`, `review`,
  `publishing` or `deployment`. Commit only additions and differences.
  Put CI reporting in publishing and host procedures in deployment.
- A team can track the same layout in a separate private repository.
  Each clone sets `git config --local template.projectInstructions /absolute/path/to/.agents/project`.
  That directory needs AGENTS.md and must be outside all product worktrees.
  Use one project source. Commit private changes in that repository's own
  change worktree. Keep its contents out of public commits and evidence.
- Use `personal` only for individual preferences. The primary checkout's
  ignored `.agents/personal/preferences.md` applies to all linked worktrees.

Rerun discovery, check the selected guide and run `pnpm run check:instructions`
after staging. Extensions cannot weaken shared safety or approval rules.
