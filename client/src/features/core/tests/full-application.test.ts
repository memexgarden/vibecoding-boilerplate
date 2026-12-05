import { describe, expect, inject, it } from "vitest";
import { createFullApplication } from "./full-application.js";
import { TEST_OWNER_CREDENTIALS } from "./test-owner.js";

describe("full application fixture", () => {
  // This test builds two applications, and the default limit allows for one.
  it("should give each application its own database", async () => {
    const first = await createFullApplication();
    const second = await createFullApplication();
    const readNames = async ({ backend }: typeof first) => {
      const users = await backend.db
        .selectFrom("user")
        .select("name")
        .execute();
      return users.map((user) => user.name);
    };

    await first.backend.db
      .updateTable("user")
      .set({ name: "Changed" })
      .execute();

    expect(await readNames(first)).toEqual(["Changed"]);
    expect(await readNames(second)).toEqual([TEST_OWNER_CREDENTIALS.name]);
  }, 40_000);

  it("should start the backend again on the same database, where the session of the owner is still valid", async () => {
    const { owner, restartBackend } = await createFullApplication();
    const cookie = inject("databaseTemplate")
      .signedIn.setCookies.map((setCookie) => setCookie.split(";")[0])
      .join("; ");

    const restarted = await restartBackend();

    const session = await restarted.services.auth.getSession({
      headers: new Headers({ cookie }),
    });
    expect(session?.user.id).toEqual(owner.id);
  });

  it("should refuse queries after destroy and restore golden rows for the next application", async () => {
    const first = await createFullApplication();
    await first.backend.db
      .updateTable("user")
      .set({ name: "Mutated" })
      .execute();
    await first.backend.db.destroy();

    await expect(
      first.backend.db.selectFrom("user").select("name").execute(),
    ).rejects.toThrow();

    const second = await createFullApplication();
    const users = await second.backend.db
      .selectFrom("user")
      .select("name")
      .execute();
    expect(users).toEqual([{ name: TEST_OWNER_CREDENTIALS.name }]);
  });

  it("should advance database timestamps across statements inside one test", async () => {
    const { backend, owner } = await createFullApplication();
    const insertError = (key: string) =>
      backend.db
        .insertInto("trackedError")
        .values({
          userId: owner.id,
          level: "error",
          key,
          title: key,
          message: key,
          source: "backend",
          path: null,
          details: null,
          resolvedAt: null,
          dismissedAt: null,
        })
        .returning("createdAt")
        .executeTakeFirstOrThrow();

    const first = await insertError("error-1");
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await insertError("error-2");

    expect(second.createdAt.getTime()).toBeGreaterThan(
      first.createdAt.getTime(),
    );
  });

  it("should reboot a pooled database if a previous test changed the public schema", async () => {
    const first = await createFullApplication();
    await first.backend.db.schema
      .alterTable("trackedError")
      .addColumn("temp_ddl_col", "text")
      .execute();
    await first.backend.db.destroy();

    const second = await createFullApplication();
    expect(
      await second.backend.schemaTools.findStandardColumnProblems(
        second.backend.db,
      ),
    ).toEqual([]);
    const tables = await second.backend.db.introspection.getTables();
    const trackedError = tables.find((table) => table.name === "tracked_error");
    expect(trackedError?.columns.map((column) => column.name)).not.toContain(
      "temp_ddl_col",
    );
  });
});
