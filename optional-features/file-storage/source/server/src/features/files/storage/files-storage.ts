import { sql } from "kysely";
import type { BackendStorageProps } from "../../core/storage/types.js";
import type { FileContent } from "./types.js";

export class FilesStorage {
  constructor(private readonly deps: BackendStorageProps) {}

  async lockOwner(userId: string) {
    // The owner exists even before the first upload. Each write locks the same row.
    await this.deps.db
      .selectFrom("user")
      .select("id")
      .where("id", "=", userId)
      .forUpdate()
      .executeTakeFirstOrThrow();
  }

  async usedBytes(userId: string, exceptId?: string) {
    let query = this.deps.db
      .selectFrom("privateFile")
      .where("userId", "=", userId)
      .select(
        sql<string>`coalesce(sum(octet_length(body)), 0)::text`.as("bytes"),
      );
    if (exceptId) {
      query = query.where("id", "!=", exceptId);
    }
    return Number((await query.executeTakeFirstOrThrow()).bytes);
  }

  get(userId: string, id: string) {
    return this.deps.db
      .selectFrom("privateFile")
      .select(["contentType", "body"])
      .where("userId", "=", userId)
      .where("id", "=", id)
      .executeTakeFirst();
  }

  save(userId: string, file: FileContent, id?: string) {
    if (id) {
      return this.deps.db
        .updateTable("privateFile")
        .set(file)
        .where("userId", "=", userId)
        .where("id", "=", id)
        .returning("id")
        .executeTakeFirst();
    }
    return this.deps.db
      .insertInto("privateFile")
      .values({ userId, ...file })
      .returning("id")
      .executeTakeFirstOrThrow();
  }

  delete(userId: string, id: string) {
    return this.deps.db
      .deleteFrom("privateFile")
      .where("userId", "=", userId)
      .where("id", "=", id)
      .returning("id")
      .executeTakeFirst();
  }
}
