# Setup and commands

## Requirements

Install [pnpm](https://pnpm.io/installation). On macOS or Linux, run
`curl -fsSL https://get.pnpm.io/install.sh | sh -` even without Node. Open a new
shell to load the updated profile. Use `pnpm run` or `pnpm exec node` for the
pinned pnpm and Node versions. Development includes PostgreSQL. Tests need no
external database server. Production requires PostgreSQL.

## Environment

Backend commands read the root `.env`. Copy `.env.example` there. Keep it
private and untracked. Process variables override file values.

| Variable                    | Value                                                |
| --------------------------- | ---------------------------------------------------- |
| `DATABASE_URL`              | Required PostgreSQL URL                              |
| `BETTER_AUTH_SECRET`        | Required session secret, 32+ characters, no default  |
| `BETTER_AUTH_URL`           | Required HTTP(S) backend origin without a path       |
| `APP_ACCOUNT_MODE`          | `single-owner` (default) or `open-sign-up`           |
| `APP_OWNER_EMAIL`           | Required for single owner                            |
| `APP_TWO_FACTOR`            | `off` (default), `optional` or `required`            |
| `APP_TRUSTED_ORIGINS`       | Allowed frontend origins, comma-separated            |
| `APP_CLIENT_ADDRESS_HEADER` | Client address header behind a proxy only            |
| `HOST`, `PORT`              | Bind address and port, default `127.0.0.1`, `3000`   |
| `LOG_FORMAT`                | `json` (default) or `pretty` (development example)   |
| `LOG_LEVEL`                 | Minimum `debug`, `info` (default), `warn` or `error` |
| `VITE_API_BASE_URL`         | Absolute frontend API URL for cross-origin requests  |

Generate a secret locally.

```sh
pnpm exec node --input-type=module -e 'import { randomBytes } from "node:crypto"; console.log(randomBytes(32).toString("base64"))'
```

### Account modes

Choose one mode and keep it. Single-owner disables registration and refuses
sessions for other emails. Open sign-up admits anyone through `/sign-up`. Skip
owner settings and setup.
[Email verification and self-service resets](decisions.md#authentication) are
unavailable.

### A lost password

`pnpm run auth:reset-password` prompts interactively and ends all account
sessions. Omit the address for the owner. For open sign-up, append the email.

## Two-factor authentication

Better Auth stores two-factor secrets in the application database. All modes
keep `twoFactor` and `user.twoFactorEnabled`, so switches need no migration.
Invalid values stop startup.

- `off` or empty requires no new enrollment. It hides setup and returns 403
  "Two-factor authentication is off" on setup routes. Existing enrollment still
  requires codes and permits backup code replacement.
- `optional` adds `/two-factor` to the sidebar.
- `required` shows only setup until enrollment. Only `/api/me`
  (`twoFactor.setupRequired`), error history, two-factor routes and sign-out
  remain accessible.

Setup offers a key, `otpauth://` link and `QrCode` from
`core/ui/registry/qr-code/`. Keep it black on white for cameras in both themes.
There is no email delivery. "Trust this browser" permits password-only access
for 30 days, renewed at each sign-in.

For lost devices and backup codes, run
`pnpm run auth:reset-two-factor person@example.com` (omit email for the owner).
It disables enrollment, revokes browser trust and ends sessions. Required mode
prompts again on next sign-in.

## First run

1. Run `pnpm install` and configure `.env`.
2. For single-owner, run `pnpm run auth:setup-owner`. Use an interactive
   terminal. It applies migrations and prompts for name and password. Never pass
   passwords as arguments.
3. Run `pnpm run dev`. Open <http://localhost:5173> and sign in or register.

## Development

`pnpm run dev` starts two compilers to build and watch `common` and the server
alongside Node and Vite. Server edits restart Node. Shared changes restart Node
and reload the page. Vite updates client code in place. Restart after `.env`
changes. Vite forwards `/api` using backend `HOST` and `PORT` from the same
environment. Requests wait up to 10 seconds for backend health after restart.

### The branch at the start of an agent session

`.agents/hooks/check-branch-is-current.ts` fetches `main` from the tracking
remote (default `origin`) at session start in Claude Code and Codex. For stale
branches it reports the commit count and instructions to both the person and
agent. Fetch failures are silent. Codex requires trusted hooks.

### Slow commands of an agent

`.agents/hooks/warn-slow-commands.ts` advises focused checks after one minute,
with stronger advice after five. Run full checks once at the end. Only the agent
sees the message. Commands continue. Codex deletes its temporary timestamps when
commands finish. Claude Code supplies duration except for background work.

### The development database

`pnpm run dev`, `pnpm run db:migrate` and `pnpm run auth:setup-owner` reuse any
PostgreSQL at `DATABASE_URL`. Remote URLs pass through unchanged. For an idle
local port they start `embedded-postgres` until exit. Use different ports for
simultaneous checkouts or they silently share data. Each worktree stores data in
`.data/postgres/` and logs in `.data/postgres.log`. Example credentials are
local only. Development auto-migrates local databases only. `pnpm run db:reset`
deletes embedded data.

### Disk space of worktrees

Each worktree has its own database, builds and caches. Git ignores them, so
finished worktrees fill the disk unnoticed. `pnpm run change clean` lists the
worktrees that can go and why the others stay. Add `--apply` to remove them. It
keeps branches, and it keeps a worktree that is unmerged, changed, locked, in
use, or that has a setting in `.env` which the main checkout lacks, such as an
API key. Copy such a setting to the main checkout first. Local ports,
addresses and `BETTER_AUTH_SECRET` may differ. Other ignored files go with the worktree.

pnpm already shares `node_modules` between worktrees. On APFS `du` counts the
shared blocks again for each one, so it shows gigabytes that are not in use.

### The pre-commit hook

Installation sets up [pre-push](agent-review.md#sign-off-of-a-local-review) and
`lint-staged`. Before commit it runs these checks and Prettier.

- [Secret detection](../../scripts/check-staged-secrets.ts) checks additions for
  environment files, private keys and known tokens. Reports show locations only.
  For a confirmed false positive, agents need approval before retrying with
  `SKIP_SECRET_CHECK=1` and a `Not-a-secret: <reason>` commit line. Agent review
  covers private data and secrets that patterns miss. Local and CI checks scan
  each new commit except those with `Not-a-secret:`. They catch values deleted
  in later commits. They warn if `core.hooksPath` bypasses hooks.
- [File size](../../scripts/check-staged-file-size.ts) and
  [CI](ci.md#checks-with-a-baseline) reject new or growing files over 20,000
  bytes (5,000 estimated tokens). Exclude binaries and mark generated files
  `linguist-generated` in `.gitattributes`.

## Database migrations

`pnpm run db:migration:create <name>` creates and registers a
[migration](database.md#database-schema) in
`server/src/features/core/database/migrations/`. For tables new on this branch,
edit the migration that creates them. The create command lists new branch
migrations. Checks reject separate alterations. `pnpm run db:migrate` uses
`DATABASE_URL` locally. For deployment, supply
[`MIGRATION_DATABASE_URL`](database.md#database-roles) only in the migration job
environment.

While `hasDeployedDatabase` in
`server/src/features/core/database/deployment.json` is false, edits to
migrations on `main` require each developer to run `pnpm run db:reset` after
merge. Missing or changed applied files fail hash checks and stop migrations in
development and migration commands. Both name the affected files. Reset only
development databases.

## Changes from the template

Follow `sync-template` and the [sync guide](sync.md).

### Rules of one project

See [project rules](sync.md#rules-of-one-project).

### Exact versions

See [version pins](sync.md#exact-versions).

### Swamp

See [Swamp](sync.md#swamp).

### Files that come from the template

See [file protection](sync.md#files-that-come-from-the-template).

### Lint rules of a project

See [lint configuration](sync.md#lint-rules-of-a-project).

### Paths that a project takes over

See [path ownership](sync.md#paths-that-a-project-takes-over).

## Agent review of pull requests

See [review rules and configuration](agent-review.md).

## Beads issue tracker

See [Beads](beads.md) for `pnpm run issues:init`, joining and release steps.

## Production

The default [host](hosting.md) runs Node continuously. It does not serve the
frontend. Supply deployment files, frontend hosting and content security policy.

- Set HTTPS `BETTER_AUTH_URL` for secure cookies. Behind a proxy set
  `APP_CLIENT_ADDRESS_HEADER` to its client header (e.g. `x-forwarded-for`) to
  avoid shared sign-in limits.
- Before deploying data, set `hasDeployedDatabase` true. Before each deployment
  run `pnpm run release:check --ref <commit>` and complete
  [release steps](beads.md#release-steps).
- Run `pnpm run build` and `pnpm run db:migrate` before starting each version
  with `pnpm --filter server start`. Startup never migrates.
- Leave `LOG_FORMAT` unset for JSON lines on stdout. Probe `GET /health` for
  liveness and `GET /health/ready` for readiness.
- Reset passwords interactively on the host with server environment and
  `pnpm --filter server run auth:reset-password`.

### Error tracking

[`errorCapture`](error-tracking.md) reports request and render failures through
toasts and signed-in history in `tracked_error`. Logs remain separate.

## Commands

Prefix each script with `pnpm run`. For example, `pnpm run check` runs the
default checks.

- `dev` watches both apps. `build` and `typecheck` cover all workspaces.
- `check` runs `ci:checks` for static, build and infrastructure checks. Run
  product suites separately. Use `lint` for linting, `pnpm run format` for
  Prettier and `pnpm run test` for hook, lint, script and workspace tests.
- `test:feature <path>` builds before application tests. `test:browser` runs
  Playwright build checks. `test:e2e` runs scheduled black box scenarios locally
  on request. Install browsers once with `test:browser:install` and
  `test:e2e:install` respectively. `check:black-box-coverage` validates the
  manifest. `test:live-start` uses real PostgreSQL.
- `template:sync plan` lists incoming commits. Local checks of
  `pr:ready draft`, `pr:ship` and `pr:push` mirror `ci.yml` through
  `scripts/ci-inputs.ts` and include the [rendering benchmark](testing.md#rendering-benchmark).

Use `pnpm --filter server dev`, `pnpm --filter client dev` or
`pnpm --filter client test` for individual workspaces.
`pnpm --filter server start` runs the built server without watching. Client
tests include unit and application projects. Client development, type checks and
tests build API types and shared code in `dist` first. Editors use TypeScript
project references directly.

## Local resource limits

On macOS and Linux, install the optional [Ripsaw CLI](https://github.com/shreeve/ripsaw)
on your PATH to share a CPU budget across projects. Use the usual pnpm
commands. The local runner submits each check once. For a heavy standalone
command outside those scripts, use `ripsaw run -j project:task -- command`.
Ripsaw records the command, so keep secrets out of its arguments.
Use `pnpm run dev-slot:status` to see the pool and local watchdogs.
The watchdog still enforces the time and stall limits. Each tool keeps
its worker cap. CI keeps its existing parallelism.

Local `pnpm run check` uses the pinned Turborepo CLI for root checks
listed as `//#check:…` in `turbo.json`. Include all inputs, even ignored
build declarations, before adding a deterministic check. Only successful
results go into the local cache. Run the underlying check directly for fresh
output. CI runs every selected check directly. Keep live tests, branch
checks, secrets scans and release evidence out of this cache.

Without Ripsaw, or with an explicit `DEV_SLOT_ROOT` or `DEV_SLOT_MAX`,
heavy checks, builds, tests, browser runs and mobile runs wait in one queue of
`scripts/dev-slot.ts` under `/tmp/dev-slots` on POSIX (or `%TEMP%\dev-slots` on
Windows). All worktrees and repositories derived from this template share it,
so parallel agents queue instead of thrashing memory. CI (`CI=true`) bypasses
the gate and keeps full runner parallelism.

- **Start:** The queue measures the processor and memory of each job and expects
  the same of the next job of that kind. The first job in line starts when that
  load is free, or when no other job runs. A job of an unknown load counts as 2
  cores and 3 GB. No job counts as more than half of the cores. Windows has no
  measurement of single jobs.
- **Order:** The job with the earliest time goes first. For a job of a branch that
  is the first `pr:ship` or `pr:push` of the branch, or the check step of its first
  Swamp `pr-ship`. A pull request so keeps its place when it comes back with its
  next check. Any other job has the time at which it joined the queue.
- **End:** A job over its time limit fails. A job also fails when it stalls: for 5
  minutes it uses almost no processor and starts no process. The queue looks once
  each second, so it can miss a shorter command. Time in which the job waits for
  another job does not count. The queue stops its process and the
  processes below it. A background process that lost its parent stays. A hanging
  job with a busy child, such as an emulator, only ends at its time limit.

| Variable                 | Value                                                            |
| ------------------------ | ---------------------------------------------------------------- |
| `DEV_SLOT_ROOT`          | Override the shared queue directory (default `/tmp/dev-slots`)   |
| `DEV_SLOT_MAX`           | Max concurrent jobs, also when more would fit (default `5`)      |
| `DEV_SLOT_MAX_MINUTES`   | Time limit of a job without `--max-minutes` (default `60`)       |
| `DEV_SLOT_STALL_MINUTES` | Quiet time after which a job has stalled (default `5`)           |
| `DEV_LOCAL_WORKERS`      | Local worker cap for Vitest, Playwright, oxlint and script tests |
| `DEV_SLOT_BYPASS`        | Set `1` to bypass the queue and worker caps                      |

See the jobs that run and wait with `pnpm run dev-slot:status`.
