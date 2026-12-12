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
