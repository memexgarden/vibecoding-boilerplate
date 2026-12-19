import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createFullApplication } from "./full-application.js";

it("decodes application/pdf and rejects damaged or mislabeled files", async () => {
  const { transport, backend } = await createFullApplication();
  const bytes = new Uint8Array(
    readFileSync(new URL("./files/square.pdf", import.meta.url)),
  );
  const endpoint = "http://app.test/api/files";
  const send = (body: Uint8Array<ArrayBuffer>, type = "application/pdf") =>
    transport.fetch(endpoint, {
      method: "POST",
      headers: { "content-type": type },
      body,
    });
  expect((await send(bytes.slice(0, 40))).status).toBe(400);
  expect((await send(new TextEncoder().encode("Invalid"))).status).toBe(400);
  expect(
    await backend.db.selectFrom("privateFile").select("id").execute(),
  ).toEqual([]);
  const saved = await send(bytes);
  expect(saved.status).toBe(201);
  const read = await transport.fetch(
    endpoint + "/" + (await saved.json()).result.id,
  );
  expect(new Uint8Array(await read.arrayBuffer())).toEqual(bytes);
});
