# Tooling and template sync decisions

## Development and builds

- pnpm downloads the `.nvmrc` version via `devEngines.runtime`, independent of
  PATH. `pnpm run check` compares `packageManager` with the effective
  `devEngines.packageManager` and every `pnpm/action-setup` version. A
  cherry-pick can silently update only one of several identical CI steps.
- Source uses `.js` imports and TypeScript parameter properties. `pnpm run dev`
  combines incremental `tsc --watch` with `node --watch` on `dist`. The initial
  watch build avoids a second restart. Vite holds API requests until the health
  route responds.
- React Compiler owns memoization. `panicThreshold: "all_errors"` stops silent
  skips that once affected 105 Memex components. Use Babel 7 via
  `@rolldown/plugin-babel`. Compiler 1.0.0 fails on destructured defaults with
  Babel 8. The Vite Rust alternative is experimental. Build time rose from 0.75
  to 3.7 seconds.
- Lint keeps `no-unused-private-class-members` off. From 1.98.0, oxlint applies
  it to TypeScript `private` members and reports members that an `Effect.gen`
  generator reads through `this`. Turn it on when
  [the false positive](https://github.com/oxc-project/oxc/issues/31538) is fixed.
- `client/build/chunk-utilities.ts` compiles Tailwind per chunk with
  `@tailwindcss/node` and `@tailwindcss/oxide`. A shared foundation omits
  utilities. This excludes tests and unused components. Initial CSS fell from
  266 KB to 189 KB (35 to 26 KB compressed). One lazy Memex page fell from 300
  KB to 95 KB. Keep complete class literals in bundled source. Within a layer
  the last sheet wins conflicts. Development's single sheet can hide missing
  classes.

## Database

Pinned `embedded-postgres` gives each worktree local data without Docker
overhead on Macs. Development exercises the production `pg` driver while tests
use PGlite. The beta package uses third-party binaries and needs the install
script permitted for four platforms in `pnpm-workspace.yaml`.

Upgrade production, development and tests together. PostgreSQL 19 could accept
SQL that production 18 rejects. Renovate keeps `@electric-sql/pglite` below
0.6.0 and `embedded-postgres` below 19. Projects without Renovate receive
updates through sync.

Keep engine-specific rules in [database](../database.md) so another stack can
replace one document. Migration checks address three distinct risks.

- Match plain SQL table names to reject a branch migration that changes a table
  created by another migration on that branch. A file limit would reject
  independent changes and miss mixed migrations. Matching plain SQL avoids a
  parser dependency.
- Kysely tracks names only. Fresh tests can pass while an existing database
  retains older SQL. Store a hash of statements captured by a non-executing
  driver. Compiler and formatting changes leave it intact.
- Before deployment, merged SQL changes can require a fresh development
  database. Afterward, `hasDeployedDatabase` blocks changed SQL using the same
  hash. Edits that preserve the SQL remain valid. The database still detects
  drift if the flag was missed.

## Template sync

[Sync](../sync.md) moved inconsistent manual steps into tested rules in
`scripts/sync-template.ts`. Swamp orders commands. Each requires an account. CI
and users without Swamp accounts can run Node directly. Stop for judgment on
unresolved conflicts. `telemetryDisabled: true` in `.swamp.yaml` prevents
reporting command, workflow and step names with account identifiers for everyone
in the checkout. This removes an unnecessary third-party data transfer. Swamp
still contacts swamp-club.com for account checks.

- Cherry-pick commits individually to omit inapplicable changes and isolate
  conflicts. A merge would mark everything taken. `template-version.json`
  records progress.
- Merge `package.json` by key so adjacent dependency updates stay independent.
  Different dependency sets prevent a reliable lockfile merge. Keep the project
  lockfile when template changes do not apply. `pnpm install` reconciles direct
  dependencies but can miss indirect updates.
- Sync, hooks and CI share `ownPaths` in the project version file. Sync reads
  path declarations from the template, so project exceptions belong in this
  separate list. Reserve it for replaced or deleted paths because it ends all
  updates to them. Let Git merge small edits. `own` requires a terminal because
  editor hooks miss shell commands. Projects cannot take over checks that
  maintain template compliance.

### Project extensions

Protect `templateOwned` files in `scripts/template-paths.json` to avoid
recurring conflicts and inconsistent rules. This includes `.oxlintrc.json` and
shared fixtures. Customize test composition, sign-in and databases in
`core/tests/index.ts`. Pass `backendOptions` and list extensions in
`core/database/pglite-extensions.ts`.

Keep project text out of the frequently updated agent index, decisions and setup
guides. These files changed 77 times in 164 template commits. Local edits and
automatic table padding caused repeated conflicts. Move existing additions to
`docs/agents/project/` in one commit. Use plain text for template-only paths in
the shared index. `AGENTS.md` imports optional project rules on an unquoted line
because Claude Code ignores code spans. `AGENTS.override.md` would replace the
shared rules in Codex. The template omits project rules because sync would
install them once. Both agents ignore absent optional files.

The review rule `override` permits exceptions only in
`docs/agents/project/reversals.md`. Give reasons and approvers for each. Agent
review reports each entry. A single place in the code that breaks a rule on
purpose goes in `docs/agents/project/review-exceptions.md` instead. Replace
whole documents for a different stack. Hooks and CI protect `personOnly` files
even without review secrets.

Only a person can change `lint.project.json`. It lives at the root because the
template owns `lint/`. A second oxlint run can tighten rules without a `vendors`
key. Most keys relax checks, with three exceptions.

- `removedNames` bans deleted names.
- `responsiveDialog` changes the suggested import.
- `effectSourceRoots` extends `pnpm run check:effect` beyond workspace source. A
  separate lint run cannot compare branch and base.

`externalCaller` exempts non-browser writes from the route contract without a
lint entry and rejects requests with `Origin`. To avoid cycles, restrict
cross-feature imports in project shared features to template shared features,
and Services in project Core Service features to template Core Services.

## Checks and review

Session hooks compare against the tracking remote's main branch. CI does not
rerun when main moves, and a branch without a conflict keeps its base. In
December 2026, 30 merged pull requests of one project had 159 merges of main.
Each one voided the local review, the checks and the sign-off of the head. In
the template, 7 of 40 such merges had a conflict. So review each change once and
test the combination once, in the [merge queue](../ci.md#merge-queue). The agent
review does not see a problem that exists only in the combination. The editor guard asks in Claude Code. It denies in Codex because an
unsupported confirmation request can fail and allow the edit. Shell writes
bypass editor guards.

The ownership check runs trusted default-branch code via `pull_request_target`.
A repository variable names maintainers because collaborators can all be admins.
Private Free repositories lack branch protection and code owners. Labels rerun
the trusted check. Review events could run modified workflows. Compare protected
pull request diffs before and after pushes to ignore unrelated updates from
main. Retain approval when those diffs match.

`pnpm run check` builds common and server once, finishes independent checks in
parallel and lists failures. It replaces `check:scripts` with
`test:scripts:affected` for local work. Run
application tests separately or through [CI](../ci.md) and local pull request
checks.

`pnpm run issues:init` protects secret hooks from `bd init` changes to
`core.hooksPath` and suppresses unwanted instructions. It replaces the initial
commit from beads and fails if `core.hooksPath` remains set. Scan every branch
commit before pushing. A later deletion leaves secrets in history. Accepted
values need commit message records that survive rebases and reach CI.

[Agent review](../agent-review.md) checks rules that need judgment. On the
largest October 2026 sample, Opus found eight problems, Codex Sol seven and both
together twelve of sixteen. Astra found nine but cost more, so Codex Sol was the
second reviewer until December 2026. Then the maintainer chose GPT-6.3 Astra and
accepted its higher price per token. No sample compares GPT-6.3 Astra with Sol
yet. The model has a fixed version, because Codex has no alias for the newest
model. Separate runs per rule almost doubled cost without improving totals. Each model checks all shared
and project rules against changes, title, description and commits. A
[small follow-up](../agent-review.md#small-follow-ups) of a local review has one
model since December 2026. In 41 follow-ups, 22 of up to 100 lines gave 11 new
findings and 2 serious ones, and 7 above 400 lines gave 127 and 17. The limit
counts what both models did not read, so the missing second reader stays small. After a
pass on the same repository, text edits alone get automated checks. A `## Regression
test` section is reviewed again, so that no exception skips its approval. Keep
change-specific reasons there to avoid filling guides with history. Findings
fail CI because comments alone can go unread. A project can list the rules that
block when many small findings delay changes. The others become issues. Up to three notes per model can
suggest future rules without blocking CI. `pull_request_target` runs the
trusted workflow and scripts of the default branch. They read proposed files as
data, because a pull request must not change its review or read its secrets.

The Codex CLI supports subscription login. The action requires an API key. Run
jobs serially and save refreshed login data to the secret after each run with a
personal access token. Refresh invalidates the previous token about every eight
days. A self-hosted runner could store the login locally without a personal
access token but would need a dedicated machine.
