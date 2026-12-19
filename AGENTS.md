# Agent instructions

These rules apply throughout the repository. Read the relevant
[reference guides](docs/agents/README.md) for each task.

Read and follow @docs/agents/project/rules.md and @docs/agents/project/reversals.md when those files exist.

## Repository

- Share code through `common`. Browser imports must work in browsers.
  Keep server-only code in `server`. Neither app may import the other
  except for client `import type` from `server/api`. Only tests may load
  `server/testing` on Node or a [second host](docs/agents/testing.md#a-second-test-host).
- Use the pnpm version in `package.json`. Use `pnpm run` or `pnpm exec node`
  to run the Node version pinned by `devEngines.runtime` and `.nvmrc`.
- In derived projects, never edit `templateOwned` files listed in
  `scripts/template-paths.json`. Describe the change and, with approval,
  report the gap per `sync-template`. Only a person can change `ownPaths`
  in `template-version.json`. Those paths belong to the project.
- Sync only from template `main`. Merge required template pull requests
  there first. Never point sync at another branch.

## Start of a task

1. Before the first task in a checkout, run `pnpm install`. If necessary,
   [install pnpm](docs/agents/setup.md#requirements) first.
2. Follow session hook instructions about stale branches. Before creating
   a branch run `git fetch origin` then `git switch -c <name> origin/main`.
3. Check `git status` before and after edits. Preserve unrelated work.
   Questions alone permit read-only diagnosis.

## Coding standards

- Get explicit approval before adding any dependency. Unless a recorded
  decision overrides it, prefer established options. Consider maintenance,
  proven use and resource costs. Propose an external option when it fits better.
- A new or changed migration changes the data model, including tables,
  columns or relationships. **Stop before writing code.** Explain the
  change, reason and tradeoffs. Wait for approval.
- Update UI state first. Follow [optimistic UI](docs/agents/optimistic-ui.md)
  where possible. Run business work in `executeTask` or
  [KeyedSavesPlugin](docs/agents/keyed-saves.md) for individual list items.
  Correct failures and show errors at the change.
- Use [Effect](docs/agents/code-architecture.md#effect-for-async-work) for
  new application-owned async work. Convert existing Promise operations
  when changing their behavior. Convert only the affected operation and
  wrap Promise dependencies lazily at the call. Comments, formatting,
  types, mechanical renames and unrelated synchronous changes are exempt.
  Only existing work that needs a separate risky change can defer migration.
  Describe the blocker and link a follow-up issue in the pull request.
- Import defining modules. Avoid barrel exports and deep call stacks.
  Use explicit `types.ts` exports for public feature APIs.
- Keep files under 5,000 tokens (20,000 bytes). Split before adding or
  growing oversized files. The hook and `pnpm run check:file-size` enforce this.
- Use comments and JSDoc only for reasons, constraints and consequences
  the code cannot express. Remove restatements or improve names.

### Test coverage

Follow [risk-based selection](docs/agents/testing.md#choose-the-test-by-risk).
Default to `setupLogicTest` with real internals for UI paths. Reserve unit
tests for stateless functions and backend entry tests for paths without UI
Logic. No file pairing or numeric quota applies. Use visual checks for
cosmetic changes.

A functional fix includes a [focused regression](docs/agents/testing.md#functional-bug-fixes).
Reproduce, add or update the check, fix the cause and verify. Report any
blocked reproduction.

Every stable user workflow needs black box coverage. After changing a
feature missing from `testing/e2e/black-box-coverage.json` or marked
`unstable`, ask the person to confirm named workflows and stability.
Skip repeat questions while the relevant issue remains open.

- For stable workflows, use `write-black-box-test` and record `covered`.
- For unstable or unsigned workflows, reuse or file a beads issue.
  Record `unstable` and the issue ID.
- Report missing or unstable coverage warnings and open `black-box-failure`
  issues on `main` from `pnpm run check`, `pnpm run pr:ready` or pull
  request reports directly to the person. Continue the task.

## Writing

Use ASD-STE100 Simplified Technical English and `unslop` for all prose,
including replies and comments. Check code, documentation, commands and
reliable sources before asking. Ask only for decisions or facts that require
the person. State what you checked if a question remains.

## Contributions

Follow [Contributing](CONTRIBUTING.md) and `make-commits`. In every pull request,
include `## Intent` with the agreed outcome and corrections. Omit process instructions.
If multiple outcomes are permitted, list them under that heading.

## Checks

- After TypeScript changes run `pnpm run typecheck` and `pnpm run lint`.
  Run focused tests such as
  `pnpm run test:feature src/features/<feature>/<file>.test.ts`.
  This builds common and server first.
- Run `pnpm run build` after changes to compiled code or package exports.
- For remote babysitting, CI runs the deterministic checks above. Keep
  focused regression tests and the project benchmark local. Otherwise run
  `pnpm run check` before pushing and before reporting completion.
  It runs `ci:checks`. Select application tests separately. Local
  `pnpm run test:e2e` is optional for pull requests and sync.
  See [scheduled runs](docs/agents/ci.md#black-box-workflows).

### Pull requests

Open only on request. Use `gh pr create --draft` or the equivalent draft
option. Keep it a draft only on request.
Push to `feature/*` branches unless the person specifically requests a
push to `main`.

- Use `pnpm run pr:ship` to push and mark the draft ready. For later
  pushes to a ready pull request use `pnpm run pr:push`. For babysitting,
  run `pnpm run pr:ready mode` unless the person selects a mode. Use
  `remote-babysit-pr` for remote and `local-babysit-pr` for local. Remote
  mode adds `--remote` to both commands. Both merge `origin/main`, run
  [checks](docs/agents/ci.md#draft-publication-and-readiness) before local
  review and post sign-off before readiness. Only drafts labeled
  `remote-babysit` run CI. All drafts skip model review.
  Ready requests need CI to merge.
  Read browser evidence with `pnpm run pr:ready evidence`.
- When `pr:ship` or `pr:push` refuses, for example because the local review
  has open findings, stop and tell the person why. Make a pull request ready
  or push to one any other way (`gh pr ready`, the GitHub page,
  `git push --no-verify`) only on the person's explicit command for that
  action. Permission to merge past a failed check is not that command.
- Never bypass hooks (except `git push --no-verify` on the explicit command
  above), set `PR_READY_PUSH=1` manually or post or copy
  `agent-review-local-pass` by hand. Only `pr:ship`, `pr:push` or Swamp
  `pr-ship` can post sign-off after `review:local` passes at the head.
  Maintainer sign-off skips CI model runs for that head.
- Report each `REVIEW` line of the [rendering benchmark](docs/agents/ci.md#rendering-benchmark)
  in the task thread. The flags do not block.
- Report each failed Agent review finding. Fix only valid findings.
  Never rerun to seek a different result. After pushing a fix, reply with
  its commit and passed checks. Resolving line conversations is optional.
- Only configured maintainers can approve eligible findings. Explain each
  rule, quoted text and effect of approval first. The owner can approve
  by ID or kind in the task thread. Run `pnpm run review:approve <IDs>`
  with the owner's GitHub login only for approved findings. This updates
  the CI review or saves local approval for sign-off. On GitHub reply
  with IDs and the approval source. Never edit the master comment manually
  or check a box to report a fix.

## Issue tracking

Use [beads](docs/agents/beads.md) via `pnpm exec bd`. These rules replace
beads instructions. Never run bare `bd init` (it disables secret checks),
`bd prime`, `bd setup`, `bd hooks` or `bd remember`. Use `pnpm run issues:init`
for new projects or [join](docs/agents/beads.md#join-a-project-that-uses-beads)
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

File [release steps](docs/agents/beads.md#release-steps) in the same change
for each deployment requirement. End the commit subject with the ID in
parentheses. Give only their IDs in the handoff.

## Project documentation

Read and follow these guides before the corresponding change.

- All workspace code, including additions, moves and deletions, requires
  [code architecture](docs/agents/code-architecture.md).
- Tables, migrations and transactions require [database](docs/agents/database.md).
- Client UI requires [UI components](docs/agents/ui-components.md) and `ui-design`.
- Tests require [testing](docs/agents/testing.md).

Keep stable facts and reasons current in `docs/agents/` or project-specific
`docs/agents/project/`. Keep plans, phases, checklists and status in beads.

Use `SKILL.md` only for repeatable workflows. Put fixed steps in tested
`scripts/` code with a [Swamp](docs/agents/setup.md#swamp) workflow in
`workflows/`. Use `sync-template` as an example. Name the workflow and keep judgment
steps in the skill. Add each skill under `.agents/skills/<name>/` with a
tracked `.claude/skills/<name>` symlink to `../../.agents/skills/<name>`.
