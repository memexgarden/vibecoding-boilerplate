import { describe, expect, it } from "vitest";
import { createFullApplication } from "./full-application.js";

const api = "http://app.test/api";
const headers = { "content-type": "application/json" };

describe("Private API access", () => {
  it("refuses the same session in a second browser immediately after sign-out", async () => {
    const { transport, createBrowserTransport } = await createFullApplication();
    const second = createBrowserTransport();
    expect((await second.fetch(`${api}/me`)).status).toBe(200);
    expect(
      (await transport.fetch(`${api}/session`, { method: "DELETE" })).status,
    ).toBe(204);
    expect((await second.fetch(`${api}/me`)).status).toBe(401);
  });

  it("keeps a report private when another account supplies its ID or owner's ID", async () => {
    const { backend, transport, owner, createBrowserTransport } =
      await createFullApplication({ accountMode: "openSignUp" });
    const visitor = createBrowserTransport({ withOwnerSession: false });
    const signup = await visitor.fetch(`${api}/sign-up`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Reader",
        email: "reader@example.test",
        password: crypto.randomUUID(),
      }),
    });
    expect(signup.status).toBe(201);
    const report = {
      level: "error",
      key: "export",
      title: "Export failed",
      message: "Try again",
      source: "frontend",
    };
    const saved = await transport.fetch(`${api}/errors`, {
      method: "POST",
      headers,
      body: JSON.stringify(report),
    });
    expect(saved.status).toBe(201);
    const row = await backend.db
      .selectFrom("trackedError")
      .selectAll()
      .executeTakeFirstOrThrow();
    expect(row.userId).toBe(owner.id);
    const list = await visitor.fetch(`${api}/errors?userId=${owner.id}`);
    expect(await list.json()).toEqual({ errors: [] });
    expect(
      (
        await visitor.fetch(`${api}/errors/${row.id}/dismiss`, {
          method: "POST",
        })
      ).status,
    ).toBe(404);
    const write = await visitor.fetch(`${api}/errors`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...report, userId: owner.id }),
    });
    expect(write.status).toBe(201);
    expect(
      await backend.db
        .selectFrom("trackedError")
        .selectAll()
        .where("userId", "=", owner.id)
        .execute(),
    ).toEqual([row]);
  });
});

it("filters private fields on direct reports before persistence", async () => {
  const { backend, transport } = await createFullApplication();
  const marker = crypto.randomUUID();
  const response = await transport.fetch(`${api}/errors`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      level: "error",
      source: "frontend",
      key: `export?token=${marker}`,
      title: `Export failed https://example.test/${marker}`,
      message: `Authorization: Bearer ${marker}`,
      path: `/reports?signature=${marker}`,
      details: {
        status: 503,
        headers: { cookie: marker },
        body: marker,
        stack: `Error: ${marker}`,
      },
    }),
  });
  expect(response.status).toBe(201);
  const row = await backend.db
    .selectFrom("trackedError")
    .selectAll()
    .executeTakeFirstOrThrow();
  expect(JSON.stringify(row)).not.toContain(marker);
  expect(row).toMatchObject({ path: "/reports", details: { status: 503 } });
});

it("counts reports without their contents and expires only old closed rows", async () => {
  const { backend, owner } = await createFullApplication();
  for (const key of ["old", "recent", "open"]) {
    await backend.logic.errors.capture({
      user: owner,
      key,
      title: "Export",
      message: "Failed",
      source: "frontend",
      level: "error",
    });
  }
  await backend.logic.errors.resolve({ user: owner, key: "recent" });
  await backend.db
    .updateTable("trackedError")
    .set({ dismissedAt: new Date(Date.now() - 3 * 86400000) })
    .where("key", "=", "old")
    .execute();
  expect(await backend.logic.errors.counts()).toEqual([
    { level: "error", source: "frontend", total: "3" },
  ]);
  expect(() => backend.logic.errors.prune(0)).toThrow();
  await backend.logic.errors.prune(1);
  expect(
    await backend.db
      .selectFrom("trackedError")
      .select("key")
      .orderBy("key")
      .execute(),
  ).toEqual([{ key: "open" }, { key: "recent" }]);
});

it("keeps punctuation in private messages and removes URL parameters", async () => {
  const { backend, transport } = await createFullApplication();
  const marker = crypto.randomUUID();
  await transport.fetch(`${api}/errors`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      level: "error",
      source: "frontend",
      key: "export",
      title: "Retry export #4?",
      message: `Failed? Try again at /export?signature=${marker}`,
    }),
  });
  const row = await backend.db
    .selectFrom("trackedError")
    .selectAll()
    .executeTakeFirstOrThrow();
  expect(row.title).toBe("Retry export #4?");
  expect(row.message).toBe("Failed? Try again at /export");
});
