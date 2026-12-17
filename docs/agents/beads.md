# Beads issue tracker

[Beads](https://github.com/gastownhall/beads) is an issue tracker for coding
agents, with a command-line tool, `bd`. Each project uses it. The rules for
agents are in `AGENTS.md`, under "Issue tracking". Run the tool as
`pnpm exec bd`. This section writes `bd` for short.

How the issues sync:

- The issues are in a Dolt database in `.beads/embeddeddolt/`, which Git
  ignores. Dolt is a SQL database with version control. `bd` makes a Dolt
  commit after each change.
- `bd dolt push` sends the new commits to `origin` on GitHub, under the ref
  `refs/dolt/data`. `bd dolt pull` gets the commits of the other persons and
  merges them. The merge is per field. When one person closes an issue and
  another changes its priority, both changes stay.
- Nothing syncs by itself. A push fails when the remote has commits that you
  did not pull. Pull, and then push again.
- `git clone` and `git fetch` do not get `refs/dolt/data`, and GitHub shows
  no issues. Dolt also pushes a branch, `__dolt_remote_info__`, with one file
  that names the ref. No workflow runs for that branch.
- Pull requests do not show the issues, so the pre-commit secret check and the
  agent review do not see them.
- Anyone who can push to the repository can push issues. Branch protection
  does not cover `refs/dolt/data`, and `bd dolt push --force` replaces it.
- All worktrees of a clone use the database in the main checkout. One `bd`
  process at a time writes to it, and the others wait. `bd doctor` does not
  work with this kind of database.

## The bd version

`@beads/bd` in the root `package.json` pins the version of `bd`, so
`pnpm install` gives each person and agent the same one. An older
`bd` refuses a database that a newer one changed, so the version must be the
same for all.

- The `allowBuilds` entry in `pnpm-workspace.yaml` lets the install script of
  the package run. The script downloads the `bd` binary of that version from
  the GitHub release of beads, about 50 MB, and it does not check a checksum.
  Each `pnpm install` without a cache downloads it, also in CI.
- Renovate updates `@beads/bd` in the template, and the update waits for a
  person, because a new `bd` can change the database. A project gets the
  update with a sync. After that, each person runs `pnpm install`.
- When another `bd`, such as one from Homebrew, is on the `PATH`, each command
  warns about two binaries. Remove the other one.

## Join a project that uses beads

Do this one time on each machine, in the main checkout, on a branch that has
`.beads/`. `git worktree list` shows the main checkout first. An agent can do
this step.

```sh
pnpm install
pnpm run issues:join
```

[`scripts/issues-join.ts`](../../scripts/issues-join.ts) turns off the usage
metrics of `bd`, runs `bd bootstrap`, sets the mode of `.beads/` to `700`, sets
`git config beads.role maintainer`, and then lists the issues. It refuses to
run in a linked worktree, and it names the main checkout. It is safe to run
again. `swamp workflow run issues-join` runs the same command.

- The usage metrics of `bd` are on by default. They send the name of each
  command, the `bd` version, and the operating system. The setting is for
  your user, in all projects.
- `bd bootstrap` copies the issues from `refs/dolt/data`. It uses the SSH URL
  in `.beads/config.yaml`, so your SSH key for GitHub must work.
- Without the `chmod` and the `git config`, each `bd` command shows a warning.
- The template has issues of its own, in the template's repository. A project
  does not get them: `.beads/` is in `templateOnly`, so `start-project`
  removes it, and a sync leaves out each change to it. In a worktree of a
  project's repository, `bd` uses the issues of that project, so file a
  template issue from a clone of the template.

## Turn on beads in a new project

One person does this one time, after the first push of the project, in its
main checkout:

```sh
pnpm run issues:init
pnpm exec bd dolt push
git push
```

[`scripts/issues-init.ts`](../../scripts/issues-init.ts) runs `bd init` with
two flags, and the project name from `package.json` as the prefix. Give another
prefix with `--prefix <name>`.

- `--skip-hooks` keeps the [pre-commit hook](setup.md#the-pre-commit-hook). The
  hooks of beads set `core.hooksPath`, and Git then does not run the secret
  check.
- `--skip-agents` keeps the instructions of beads out of `AGENTS.md`,
  `.claude/settings.json`, and `.codex/`. Those instructions tell agents to
  file an issue before each change, and to stop the use of memory files.
- `bd init` makes a Git commit by itself, with its own message. The script
  replaces that commit with one of its own, and leaves out `.beads/README.md`,
  which describes beads in general and has its own instructions for agents.
- `bd dolt push` makes `refs/dolt/data`.

## Release steps

A change can need a step at the next deploy: a hosted variable to set, a
bucket to make, a migration to run, a setting of another service such as a
Stripe webhook, or an order such as "the backend before the web app". Beads
keeps these steps, so that the person who releases does not collect them
from the handoffs of each thread.

- One open milestone with the label `release:next` holds the steps of the
  next release. When no milestone is open, make one:
  `pnpm exec bd create --type milestone --title "Next release" --labels release:next`.
- Each step is a task with the label `release-step`, and a kind label when
  one fits: `step:env`, `step:migration`, `step:infra`, `step:third-party`,
  `step:manual`, or `step:order`. Write the title as a command. Write a
  description that an agent in a new session can act on. Name each variable
  and service, and never write its value.
- `--deps blocks:<milestone>` makes the step block the milestone, and
  `bd close` refuses the milestone while a step is open. To put one step
  before another, run `pnpm exec bd dep add <later step> <earlier step>`.
- A step that only a person can do gets a human gate:
  `pnpm exec bd gate create --type human --blocks <step>`. `bd close` refuses
  the step while the gate is open. Only the person resolves the gate, with
  `pnpm exec bd gate resolve <gate>`.
- The commit that makes the step necessary ends its subject with the step ID
  in parentheses, such as `Add the Stripe webhook route (app-a1b)`.
  `bd orphans` finds an ID only in that form, and
  `pnpm exec bd orphans --label release-step` lists the open steps that a
  commit on the current branch names.

For example:

```sh
pnpm exec bd create --title="Set STRIPE_WEBHOOK_SECRET on the hosted backend" \
  --description="..." --labels=release-step,step:env --deps=blocks:<milestone>
```

### Check and close a release

`pnpm run release:check --ref <commit to deploy>` lists the open steps of the
milestone, and each other open task with the label `release-step`, in the
order of their dependencies. For each step it names the steps and gates that
come first and the commits that need the step. It fails while a step is
open. A step that only commits on other branches name is not part of this
release, and it does not fail the check. The template has no command that
reads the migration ledger or the variable names of a host without a change,
so the check tells you to check each step by hand.

After the release:

1. Close each step that is done: `pnpm exec bd close <step>`.
2. Remove each open step from the milestone:
   `pnpm exec bd dep remove <milestone> <step>`. Then close the milestone.
3. Make the next milestone, and add each open step to it:
   `pnpm exec bd dep add <new milestone> <step>`.
4. Run `pnpm exec bd dolt push`.

## Stop the use of beads

1. In the template and in each project, keep a copy of the issues if you want
   one: `pnpm exec bd export -o <file>`.
2. In the template, remove the "Issue tracking" section and the beads lines
   of `AGENTS.md` and `docs/agents/README.md`, the `plan-in-docs` rule of the
   agent review, this section, `release:check` with
   `scripts/release-check*.ts` and its lines in `setup.md` and
   `scripts/template-paths.json`, and the `@beads/bd` package with its
   entries in `pnpm-workspace.yaml`, `knip.jsonc`, `renovate.json`, and
   `.prettierignore`. Then sync each project.
3. In the template and in each project, delete `.beads/` and the beads lines
   in `.gitignore`, and delete the data on GitHub:
   `git push origin --delete refs/dolt/data refs/heads/__dolt_remote_info__`.
4. Each person deletes the database in the main checkout: `rm -rf .beads`.
