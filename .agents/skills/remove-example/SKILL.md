---
name: remove-example
description: Remove the notes example feature from a project that started from the template. Use when asked to remove the notes example, the example feature, or the activity feature.
---

# Remove the notes example

Remove the example when a project can replace it or needs no example pages.
No script does this work. First ask which feature is the new model and
which page `/` shows. Leave template-owned files intact.

1. Adapt the table in `client/src/features/notes/README.md` for the replacement
   under its name in `docs/agents/project/rules.md`. Defer until the first
   feature if necessary. Copy the browser page error boundary test to
   the first data page, or save it until that page exists.
2. Delete the files listed under `example` and `withExample` in
   `scripts/template-paths.json`, except this skill. Include the notes-based
   errors screens. Keep `create-set-updated-at-function`. With real data,
   preserve migrations and add an approved migration to drop both tables.
   Run `pnpm run db:migration:create --sync`.
3. Under `server/src/features/core/` remove related imports, schema extensions
   in `database/database.ts`, activity in `database/standard-columns.ts`,
   Storage and Logic in `types.ts` and `compose-app.ts`, and `/notes` in
   `server/http-app.ts`.
4. Under `client/src/features/core/` remove imports, `notesDrafts` in `types.ts`,
   `live/index.ts` and `tests/index.ts`, notes in `ui/global-plugins.ts`,
   both routes and navigation in `ui/routes.tsx`. Point the start path and the
   missing-page link to the named page. With no page, `/` shows `APP_NAME`
   in an `h1` and the link goes to `/`.
5. In `testing/e2e/` remove notes from `black-box-coverage.json` and both
   `notes` and `error-history` files under `scenarios/` and `page-objects/`.
   Ask whether to replace the error history scenario.
6. Run `pnpm run check`. Remove `transaction`, `RunTransaction`,
   `BackendTransactionProps` and `browserStorage` only when no code uses them. Keep `encodeApiParam`,
   `useSignedInUser` and `useGlobalReader` public. Repeat checks. Collect
   browser, E2E and live evidence in CI after authorized publication. Do
   not require those suites locally.
7. Delete `.agents/skills/remove-example/` and `.claude/skills/remove-example`.
   Later syncs omit example files. Keep project edits in example-related
   core conflicts.
