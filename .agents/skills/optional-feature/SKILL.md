---
name: optional-feature
description: List, install or update optional features in a project made from the boilerplate. Use for private file storage, image validation, PDF validation or local error counts.
---

# Optional features

Run `pnpm run feature:list` in the project. Each feature comes from the
template commit that the project has already taken. If the commit is missing
locally, fetch the project's template remote. To take a newer version, use
the sync-template skill first.

Read the feature at that commit before installation. It is under
`optional-features/<name>/`. Explain the schema changes and dependencies
and get the approvals that AGENTS.md requires.

- `file-storage` adds a private PostgreSQL table and authenticated routes.
  It accepts UTF-8 text. The default limits are 10 MB per file and 100 MB
  per user. Set `APP_FILE_QUOTA_BYTES` in the server environment to change
  the user limit. A new database needs the migration before the server starts.
  Grant the runtime login select, insert, update and delete on `private_file`.
- `image-validation` adds file storage and Sharp for JPEG, PNG, GIF and WebP.
- `pdf-validation` adds file storage and MuPDF. Explain the AGPL or commercial
  license choice before adding it. Both decoders require a Node host that
  can start the compiled child script. The child has an empty environment
  and runs as the same operating system user. Validation does not detect malware.
- `error-counts` adds `pnpm --filter server errors:history counts`. The
  command prints local totals by severity and source. No outside service
  receives them.

Use a clean project checkout. Run `pnpm run feature:add <name>` for each
requested feature or `pnpm run feature:update` to update installed features.
The Swamp workflow `optional-feature` runs the same commands with the action
and feature name as inputs. Inspect the new files, the diff and
`installed-features.json` before committing them together. Never overwrite
a project change to resolve a conflict. Compare the source at the installed
and target commits. Preserve any migration that already ran.

Run the installed feature's tests with `pnpm run test:feature` and the paths
under `src/features/core/tests/` that the feature added to the client. Run
`pnpm run check`. The installer does not run migrations or deploy code.
