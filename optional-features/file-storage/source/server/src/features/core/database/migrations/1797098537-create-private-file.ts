import { sql } from "kysely";
import { defineMigration } from "../migration.js";

export const migration = defineMigration({
  async up(db) {
    await sql`
      create table private_file (
        id uuid primary key default gen_random_uuid(),
        user_id text not null references "user" (id) on delete cascade,
        content_type text not null,
        body bytea not null check (octet_length(body) > 0),
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      )
    `.execute(db);
    await sql`
      create trigger private_file_set_updated_at_trigger
        before update on private_file
        for each row when (old.* is distinct from new.*)
        execute function set_updated_at()
    `.execute(db);
    await sql`create index private_file_user_index on private_file (user_id)`.execute(
      db,
    );
  },
});
