import { Effect } from "effect";
import { sql } from "kysely";
import { readQueryOptions } from "../../core/storage/read-query.js";
import type { BackendStorageProps } from "../../core/storage/types.js";

/** Checks that the database answers. It reads and writes no application data. */
export class HealthStorage {
  constructor(private readonly deps: BackendStorageProps) {}

  private async executePing(signal?: AbortSignal): Promise<void> {
    await sql`select 1`.execute(
      this.deps.db,
      signal ? readQueryOptions(this.deps, signal) : undefined,
    );
  }

  ping(): Promise<void> {
    return this.executePing();
  }

  pingEffect(): Effect.Effect<void, unknown> {
    return Effect.tryPromise({
      try: (signal) => this.executePing(signal),
      catch: (error) => error,
    });
  }
}
