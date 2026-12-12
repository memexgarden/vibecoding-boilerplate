import { describe, expect, it } from "vitest";
import { createFullApplication } from "./full-application.js";

const endpoint = "http://app.test/api/files";
const text = new TextEncoder().encode("Private note");
const larger = new TextEncoder().encode("Another private note");
function upload(
  body: Uint8Array<ArrayBuffer>,
  type = "text/plain",
  method = "POST",
) {
  return { method, headers: { "content-type": type }, body };
}

describe("Private file API", () => {
  it("returns only the owner's bytes and refuses changes by another account", async () => {
    const { transport, createBrowserTransport } = await createFullApplication({
      accountMode: "openSignUp",
    });
    const visitor = createBrowserTransport({ withOwnerSession: false });
    expect((await visitor.fetch(endpoint, upload(text))).status).toBe(401);
    const signup = await visitor.fetch("http://app.test/api/sign-up", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Visitor",
        email: "visitor@example.test",
        password: crypto.randomUUID(),
      }),
    });
    expect(signup.status).toBe(201);
    const saved = await transport.fetch(endpoint, upload(larger));
    expect(saved.status).toBe(201);
    const url = endpoint + "/" + (await saved.json()).result.id;
    for (const init of [
      { method: "GET" },
      upload(text, "text/plain", "PUT"),
      { method: "DELETE" },
    ]) {
      expect((await visitor.fetch(url, init)).status).toBe(404);
    }
    const read = await transport.fetch(url);
    expect(read.headers.get("cache-control")).toContain("no-store");
    expect(read.headers.get("content-disposition")).toBe("attachment");
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(larger);
  });

  it("rejects a wrong type, damaged contents and oversized input before storage", async () => {
    const { transport, backend } = await createFullApplication();
    for (const request of [
      upload(new Uint8Array([0xff])),
      upload(text, "image/jpeg"),
      upload(new Uint8Array([0])),
    ]) {
      expect((await transport.fetch(endpoint, request)).status).toBe(400);
    }
    expect(
      (await transport.fetch(endpoint, upload(new Uint8Array(10_000_001))))
        .status,
    ).toBe(413);
    expect(
      await backend.db.selectFrom("privateFile").select("id").execute(),
    ).toEqual([]);
  });

  it("charges exact bytes once across concurrent uploads, replacement and deletion", async () => {
    const { transport } = await createFullApplication({
      backendOptions: { quotaBytes: text.length },
    });
    const responses = await Promise.all([
      transport.fetch(endpoint, upload(text)),
      transport.fetch(endpoint, upload(text)),
    ]);
    expect(responses.map((r) => r.status).toSorted()).toEqual([201, 413]);
    const created = responses.find((r) => r.status === 201)!;
    const url = endpoint + "/" + (await created.json()).result.id;
    expect(
      (await transport.fetch(url, upload(text, "text/plain", "PUT"))).status,
    ).toBe(200);
    expect(
      (await transport.fetch(url, upload(larger, "text/plain", "PUT"))).status,
    ).toBe(413);
    expect(
      new Uint8Array(await (await transport.fetch(url)).arrayBuffer()),
    ).toEqual(text);
    expect((await transport.fetch(url, { method: "DELETE" })).status).toBe(200);
    expect((await transport.fetch(url)).status).toBe(404);
    expect((await transport.fetch(endpoint, upload(text))).status).toBe(201);
  });
});
