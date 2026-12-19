# Vibecoding boilerplate

Lint enforces boundaries between the pnpm packages `server` (Hono), `client`
(React) and `common` (shared code). Notes shows how to add a table, routes,
pages and tests. Better Auth supports one owner or open sign-up through
application routes.

## Run it

pnpm downloads the pinned Node version. `pnpm run dev` starts embedded
PostgreSQL without manual setup.

```sh
pnpm install
cp .env.example .env
```

Set the secret and owner email in `.env` per [setup](docs/agents/setup.md).

```sh
pnpm run auth:setup-owner
pnpm run dev
```

Sign in at <http://localhost:5173>.

## Start a project from it

Clone this repository and run
[the start-project workflow](docs/agents/template.md). It records the commit for
future syncs. Do not fork or use GitHub's template button. Tested scripts run
through [Swamp](https://github.com/swamp-club/swamp) workflows for project
creation and [sync](docs/agents/sync.md). For existing history, see
[Adopt an existing repository](docs/agents/template.md#adopt-an-existing-repository).

## Documents

See [the guides](docs/agents/README.md), [agent rules](AGENTS.md) and
[contribution rules](CONTRIBUTING.md). [CI](docs/agents/ci.md) checks types,
lint, the application, the browser build and live startup. Renovate opens one
weekly update request for human review. Monthly lockfile updates merge
automatically after CI passes.
