# Database

These rules apply to tables, migrations and transactions. A project that uses a
different database can replace this guide.

## Cancellation

For request reads, pass `readQueryOptions(this.deps, signal)` from
`core/storage/read-query.ts` to Kysely inside `Effect.promise`. The live
PostgreSQL root selects `cancel query`. PGlite's `ignore query` stops only the
wait. Interruption does not prove rollback. Omit client signals for submitted
writes, migrations and maintenance.

## Transactions

For atomic writes, add `BackendTransactionProps` to backend Logic props. Only
Logic starts transactions, through `this.deps.transaction()`. Wrap the entire
transaction in one lazy Effect. Keep the callback Promise-based. A normal return
commits, even if the value is a failed Effect Exit. Throw to roll back. Use
`AppError` for expected failures.

```ts
// The whole transaction is one Effect. A failure rejects the callback, so the
// transaction rolls back.
return Effect.tryPromise({
  try: () =>
    this.deps.transaction(async (storage) => {
      const note = await storage.notes.create({ userId, title, body });
      await storage.activity.record({
        userId,
        action: "note.created",
        subjectId: note.id,
      });
      return note;
    }),
  catch: (error) => error,
});
```

The callback receives every Storage class bound to the transaction. Use only
these instances inside it. Only here can Logic use another feature's Storage,
unless the project allows [Storage contracts](sync.md#lint-rules-of-a-project).
Elsewhere use its own via `this.deps.storage`. Limit callbacks to reads,
decisions and writes. Only Core Services in `core` are allowed. External calls delay
commits and cannot roll back. Make them before or after the transaction. Lint
rejects transaction starts in Storage, `this.deps.storage` in callbacks and
calls of other Services in callbacks.

## Database schema

After approval run `pnpm run db:migration:create <name>`. It timestamps the file
under `server/src/features/core/database/migrations/` and updates
`migrations.ts`. Never edit that list manually. Declare rows in the feature's
`storage/types.ts` and register them in `DatabaseSchema` with the migration.

- In `up`, use one plain SQL statement per `sql` call for test compatibility.
  Quote PostgreSQL's reserved `"user"`. Quotes around other names are optional.
  Raw SQL uses snake_case and TypeScript uses camelCase. `DatabaseNames` maps
  camelCase queries and results. The auth SDK bypasses it and uses
  `BetterAuthService` column maps.
- Register extensions in `PGLITE_EXTENSIONS` in project-owned
  `core/database/pglite-extensions.ts` so test databases load them.
- Before merge, fold changes to new tables into their creation migration and run
  `pnpm run db:reset`. Separate alterations fail `pnpm run check`.
- After merge, preserve migration names and SQL and keep the files. Reverse
  changes with a new migration. Stored SQL hashes stop all migration work if an
  applied file's SQL changes or the file disappears.
- Edits preserving SQL pass. The check compares statements and parameters from
  both `up` functions at the publication base (normally `main`) and locally using a dummy driver. SQL comments
  count. Load failures count as changes.
- Only before deployment, `hasDeployedDatabase: false` in
  `core/database/deployment.json` permits merged migration changes. Each
  developer must run `pnpm run db:reset` after such a change. Set the flag to
  `true` before the first deployment with data.

The database alone sets these columns. Include both statements when creating
each application table. The trigger ignores unchanged rows.

```sql
create table "note" (
  "id" uuid primary key default gen_random_uuid(),
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
)
```

```sql
create trigger "note_set_updated_at_trigger"
  before update on "note"
  for each row
  when (old.* is distinct from new.*)
  execute function "set_updated_at"()
```

Extend `BaseTable` from `core/database/standard-columns.ts`. Types and
`database-schema.test.ts` enforce the schema. Only immutable records omit
`updated_at` and the trigger. Extend `AppendOnlyTable` and register in
`APPEND_ONLY_TABLES`. To preserve timestamps during a backfill, use
`alter table … disable trigger` and re-enable it within the migration.

## Database roles

Use one database per project. An administrator creates separate logins. The
migration login owns schema and tables. Supply `MIGRATION_DATABASE_URL` only to
the migration job, never in shared `.env`. Run `pnpm run db:migrate` before
server startup.

Grant the server login in `DATABASE_URL` only required access after migration.

```sql
grant usage on schema public to app_runtime;
grant select, insert, update, delete on
  "user", session, account, verification, rate_limit, two_factor, tracked_error
  to app_runtime;
```

For the notes example, grant select, insert, update and delete on `note` and
select and insert on `activity`. Grant access to new tables as needed. Restrict
separate worker and reporting logins to job permissions and view reads
respectively. Neither gets auth tables.

Startup rejects database or schema creation rights, privileged memberships,
public table ownership and migration-record writes. Check inherited `public`
creation grants on older databases. Local development permits the embedded owner
on loopback outside production.

To rotate, copy limited grants to a new login. Start replacements, verify
readiness and an authenticated operation, then drain old instances. Disable the
old login, close connections and revoke grants. On failure keep the previous
version on a restricted login.
