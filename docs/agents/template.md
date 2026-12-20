# The template

This public MIT template includes auth, notes and tests. Projects record their
starting commit for later cherry-picks.

## Start a project

Create an empty repository and clone the template. Follow the `start-project`
guide with the project name, product name, repository URL and account mode.
Create `.env`, push and
[configure maintainers and the label](setup.md#files-that-come-from-the-template).

[The script](../../scripts/start-project.ts) renames `origin` to `template`,
adds the new `origin`, sets names and account mode, removes template-only files
and writes `template-version.json`. The workflow checks the result and makes one
commit. Keep notes as a model or run `remove-example` before you add the first
feature.

Do not fork or use GitHub's template button. The button loses the starting
commit. Forks target the template by default and limit each organization to one
fork.

## Adopt an existing repository

Only a new clone can run `start-project`. For existing history, a person must
merge the whole template. CI, lint and agent rules require all three workspaces.
The merge gives every clone the commit for migration checks.
`git log --first-parent` hides template history.

1. Move the running app, manifest and lockfile into `legacy/` and commit. Update
   root-anchored paths in hooks, ignore files and CI. They can stop matching
   silently.
2. Pin direct dependencies in `legacy/package.json` to their locked versions and
   commit. Otherwise the new root lockfile can upgrade them.
3. Merge on a new branch. A file copy would omit the commit needed for migration
   checks.

   ```sh
   git remote add template <URL of the template>
   git fetch template
   git switch -c feature/adopt-template
   git merge --allow-unrelated-histories --no-commit template/main
   ```

4. Resolve conflicts. Keep the project README and both sets of ignore rules.
   `git ls-files -ci --exclude-standard` must print nothing. Move old agent
   rules and decisions into `docs/agents/project/{rules,decisions}.md`.
5. Repeat the startup script's changes manually. Follow `fileEdits` in
   `scripts/start-project.ts`. Use `git rm -rf` on `templateOnly` entries in
   `scripts/template-paths.json`. Keep `renovate.json` if needed.
6. Add `legacy` to `pnpm-workspace.yaml` packages and `knip.jsonc`'s
   `ignoreWorkspaces`. Exclude old directories in `.prettierignore`. Add
   `--filter '!legacy'` to recursive root `build`, `typecheck` and `test`
   scripts that use `pnpm -r`. Delete `legacy/pnpm-lock.yaml`.
7. Copy existing pre-commit commands into root `simple-git-hooks` before
   `pnpm exec lint-staged`. Keep that secret check.
8. Include `template-version.json` in the merge. Use
   `git remote get-url template` and `git rev-parse template/main`.

   ```json
   {
     "template": "<URL of the template>",
     "commit": "<full commit ID>",
     "skipped": []
   }
   ```

9. Run `SKIP_INSTALL_SIMPLE_GIT_HOOKS=1 pnpm install --no-frozen-lockfile` to
   prevent installation from silently replacing the hook shared by all
   worktrees. Commit the merge.
10. Run `pnpm exec simple-git-hooks`. Stage a violation of each rule in turn and
    verify that each commit stops.
11. Run `pnpm run check`, `pnpm run template:sync plan` and affected fast legacy
    tests. Node and indirect dependencies can change. Check browser and live
    startup in CI after authorized publication.
12. [Configure maintainers and the label](setup.md#files-that-come-from-the-template).
    For replaced template paths, use
    [`pnpm run template:sync own`](setup.md#paths-that-a-project-takes-over).

## Take a later template change

Run `sync-template` in the project. [The script](../../scripts/sync-template.ts)
cherry-picks from template `main` only, runs checks and records the new commit.
`finish` stops before committing if any included `templateOwned` file differs.
See [sync decisions](decisions/tooling.md).

## The two workflows

[Swamp](https://github.com/swamp-club/swamp) runs the scripts in order, records
runs and retries failed steps. Each clone has `.swamp.yaml`. `start-project.ts`
replaces its repository ID. Without a Swamp account, run the Node commands in
the order in the [setup](../../.agents/core/setup/start-project.md) or [sync](../../.agents/core/development/sync-template.md) guide. `pnpm run check` tests scripts. `scripts/workflows.test.ts`
validates command references without executing Swamp. After workflow edits run
`swamp workflow validate`. See [setup](setup.md#swamp).

Resolve unmatched conflicts manually. Removing notes also requires judgment.

## Change the template

Keep the app runnable and checks green for automatic updates. Commit each
independent change separately so projects can cherry-pick it.

For gaps reported through `sync-template`, choose the smallest useful change.

- Add a tested extension point only if unused projects incur no extra files,
  dependencies or instructions on every task.
- Include defaults when most projects benefit enough to justify the cost. Give
  narrower features an explicit opt-in. Close project-specific requests with a
  reason.
- Require two actual project blockers or one safety failure for new script
  mechanisms. Each project must maintain them.
- Leave email, jobs, analytics, billing, uploads and component libraries out of
  the default app. `pnpm run feature:list` lists `optional-feature` choices such
  as private uploads and local error counts.

Declare only special cases in
[template paths](../../scripts/template-paths.json). Undeclared starter files
merge normally. Projects need no declarations for their own files.
`pnpm run check:template-paths` rejects overlapping groups, including tracked
symlinks.

- Register template-only files in `templateOnly` and notes migrations in
  `withExample` in the same commit. Retain entries for older projects. See
  [path rules](../../scripts/template-files.ts).
- Existing projects receive missing `projectOwned` files once at the sync
  version. Older `sync-template.mjs` skips them. Avoid dependencies on those
  files until projects catch up.
- "Start project" creates and checks a project from the commit. If text changes
  break it, update matching edits in `start-project.ts`.
- `apply` restarts on changes to `sync-template.ts` or `template-files.ts`.
  Older scripts use old rules throughout. `plan` uses the current local script.

### Take a change from a project

Use the project repository so Git has both histories.

```sh
git fetch template
git worktree add ../template-change -b feature/<name> template/main
git -C ../template-change cherry-pick -x <commit of the project>
```

Remove project-specific changes and push the branch to the template. Keep the
`-x` reference so the next sync reports `have`.

## Dependency updates

[Renovate](../../renovate.json) groups lockfile changes to limit rebases and
repeated CI runs. Verify applicable application, browser, live-start and E2E
checks in CI as well as local `pnpm run check`.

- Sunday 12:00–24:00 UTC brings one manual "Update dependencies" request for
  minor, patch and 0.x updates. Major updates for 0.x and `review-upgrade`
  packages form a separate group. Each request includes release notes. Other
  majors get individual requests.
- On day one of each month, 00:00–12:00 UTC, lockfile maintenance merges
  automatically after CI. Monthly runs avoid weekly lockfile conflicts. Only
  pnpm enforces the age of indirect updates. Renovate's age check here would
  leave `renovate/stability-days` pending.
- The hosted service runs every four hours. Wide windows and no hourly limit
  prevent missed updates. Merging after the window avoids a second batch.
- Match Renovate's three-day minimum with `minimumReleaseAge` in
  `pnpm-workspace.yaml` (minutes). pnpm rejects younger direct and indirect
  versions even on install. For urgent fixes, list the exact version under
  `minimumReleaseAgeExclude`, e.g. `hono@4.13.14`. Remove the exception when the
  release is three days old.

### What a person does

`assignees` receive manual requests and failed automatic updates. Read release
notes. Check 0.x minor releases for API breaks and inspect `review-upgrade`
packages closely. These are `oxlint`, `better-auth`, `typescript` and
`@beads/bd`. Current 0.x dependencies include `kysely`, `@hono/zod-validator`
and `@electric-sql/pglite`.

- `oxlint` uses alpha JS plugins. Check TypeScript updates too.
- Compare Better Auth's schema with `AuthTables` and column maps under
  `server/src/features/auth/{storage/types.ts,services/better-auth-service.ts}`.
- After `@beads/bd` updates everyone must run `pnpm install` after sync. Older
  versions can reject upgraded databases.
- Keep Node aligned across `.nvmrc`, `engines` and `devEngines.runtime`. Match
  pnpm across `packageManager`, `devEngines.packageManager` and every
  `pnpm/action-setup` version. `scripts/check-node-version.ts` and
  `scripts/check-pnpm-version.ts` enforce both. Match `hono` versions across
  workspaces.

Merge after CI passes. On failure, fix the branch or close to skip that version.
Reopen from "Dependency Dashboard". To isolate a failing package, append
`{ "matchPackageNames": ["<name>"], "groupName": null }` to `packageRules`.
Remove the rule after merge or closure.

### One-time setup of Renovate

An admin installs the Mend Renovate GitHub App for "Only select repositories"
and selects the template. Selecting all starts silent mode. Hosted Community
Cloud is free for private repositories. Existing config skips onboarding. Check
"Dependency Dashboard" and [logs](https://developer.mend.io).

Keep `platformAutomerge` off. Some private plans lack required checks, so GitHub
could merge early. Renovate waits for current branches and green checks,
rebasing after each merge. This can take several runs.

Keep Dependabot alerts. Renovate also maintains Node pins and lockfiles.
Projects can use Renovate or receive updates through sync.
