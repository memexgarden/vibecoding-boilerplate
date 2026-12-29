import assert from "node:assert/strict";
import test from "node:test";
import { AnthropicAIService } from "../server/dist/features/ai/services/anthropic-ai-service.js";
import {
  createExternalHttpReplay,
  type ExternalHttpCapture,
} from "../server/dist/features/core/tests/external-http-replay.js";

test("raw replay reaches the real provider parser and normalized answer", async () => {
  const capture: ExternalHttpCapture = {
    provenance: {
      source: "Synthetic adapter contract case, not captured provider evidence",
      provider: "Anthropic",
      capturedAt: "2026-11-22T00:00:00Z",
      redactions: ["request.headers.x-api-key"],
    },
    request: {
      method: "POST",
      url: "https://api.anthropic.com/v1/messages",
      headers: {
        "x-api-key": "[REDACTED]",
        "content-type": "application/json",
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "contract-model",
        max_tokens: 100,
        system: "Extract the title",
        messages: [
          { role: "user", content: [{ type: "text", text: "A note" }] },
        ],
        output_config: {
          format: { type: "json_schema", schema: { type: "object" } },
        },
      }),
    },
    outcome: {
      type: "response",
      status: 200,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "contract-model",
        content: [{ type: "text", text: '{"title":"A note"}' }],
        usage: { input_tokens: 7, output_tokens: 5 },
      }),
    },
  };
  const replay = createExternalHttpReplay([capture]);
  const service = new AnthropicAIService({
    apiKey: "test-only-placeholder",
    baseUrl: "https://api.anthropic.com",
    models: { extraction: "contract-model" },
    fetch: replay.fetch,
  });
  const answer = await service.generate({
    purpose: "adapter replay contract",
    role: "extraction",
    system: "Extract the title",
    content: [{ type: "text", text: "A note" }],
    schema: { type: "object" },
    maxTokens: 100,
  });
  assert.deepEqual(answer, {
    output: { title: "A note" },
    model: "contract-model",
    inputTokens: 7,
    outputTokens: 5,
  });
  replay.assertExhausted();
});

function exchange(): ExternalHttpCapture {
  return {
    provenance: {
      source: "synthetic replay-helper contract case, not provider evidence",
      provider: "provider.example.test",
      capturedAt: "2026-11-22T00:00:00Z",
      redactions: ["request.headers.authorization"],
    },
    request: {
      method: "POST",
      url: "https://provider.example.test/messages",
      headers: {
        authorization: "[REDACTED]",
        "content-type": "application/json",
      },
      body: '{"input":"note"}',
    },
    outcome: {
      type: "response",
      status: 200,
      headers: { "content-type": "application/json" },
      body: '{"content":[{"text":"note"}]}',
    },
  };
}

function send(
  replay: ReturnType<typeof createExternalHttpReplay>,
  input = "note",
) {
  return replay.fetch("https://provider.example.test/messages", {
    method: "POST",
    headers: {
      authorization: "test-only-placeholder",
      "content-type": "application/json",
    },
    body: JSON.stringify({ input }),
  });
}

test("returns the raw captured response body without a network call", async () => {
  const replay = createExternalHttpReplay([exchange()]);
  const response = await send(replay);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { content: [{ text: "note" }] });
  replay.assertExhausted();
});

test("lets a caller drop the answer body without reading it", async () => {
  const replay = createExternalHttpReplay([exchange()]);
  const response = await send(replay);

  await response.body!.cancel();

  replay.assertExhausted();
});

test("preserves sanitized response headers for the real adapter", async () => {
  const capture = exchange();
  capture.provenance.redactions = [
    ...capture.provenance.redactions,
    "response.headers.set-cookie",
  ];
  if (capture.outcome.type === "response") {
    capture.outcome.headers["set-cookie"] = "[REDACTED]";
  }
  const replay = createExternalHttpReplay([capture]);
  const response = await send(replay);
  assert.equal(response.headers.get("set-cookie"), "[REDACTED]");
  replay.assertExhausted();
});

test("retains mismatches even when a caller catches the transport failure", async () => {
  const replay = createExternalHttpReplay([exchange()]);

  await assert.rejects(send(replay, "unexpected"), /does not match capture 1/);
  assert.throws(() => replay.assertExhausted(), /does not match capture 1/);
  await assert.rejects(send(replay), /does not match capture 1/);
});

test("rejects a missing capture and an unused exchange", async () => {
  assert.throws(
    () => createExternalHttpReplay([]),
    /requires at least one capture/,
  );
  const replay = createExternalHttpReplay([exchange()]);
  assert.throws(() => replay.assertExhausted(), /0\/1 consumed/);
  await send(replay);
  await assert.rejects(send(replay), /captures exhausted/);
  assert.throws(() => replay.assertExhausted(), /captures exhausted/);
});

test("requires the recorded method, URL, headers, body, and exchange order", async () => {
  for (const change of [
    { method: "PUT" },
    { url: "https://provider.example.test/other" },
    { headers: { "content-type": "text/plain" } },
    { body: '{"input":"other"}' },
  ]) {
    const capture = exchange();
    capture.request = { ...capture.request, ...change };
    const replay = createExternalHttpReplay([capture]);
    await assert.rejects(send(replay), /does not match capture/);
  }
  const first = exchange();
  first.request.body = '{"input":"first"}';
  const replay = createExternalHttpReplay([first, exchange()]);
  await assert.rejects(send(replay), /does not match capture 1/);
});

test("rejects invalid provenance and unredacted credentials before replay", () => {
  const withoutSource = exchange();
  withoutSource.provenance.source = "";
  assert.throws(() => createExternalHttpReplay([withoutSource]), /provenance/);

  const withoutTime = exchange();
  withoutTime.provenance.capturedAt = "invalid";
  assert.throws(() => createExternalHttpReplay([withoutTime]), /provenance/);

  const header = exchange();
  header.request.headers.authorization = "unredacted-placeholder";
  assert.throws(() => createExternalHttpReplay([header]), /credential header/);

  const missingRedaction = exchange();
  missingRedaction.provenance.redactions = [];
  assert.throws(
    () => createExternalHttpReplay([missingRedaction]),
    /credential header/,
  );

  const query = exchange();
  query.request.url += "?api_key=unredacted-placeholder";
  assert.throws(() => createExternalHttpReplay([query]), /credentials/);

  const cookie = exchange();
  if (cookie.outcome.type === "response") {
    cookie.outcome.headers["set-cookie"] = "session=unredacted-placeholder";
  }
  assert.throws(() => createExternalHttpReplay([cookie]), /credential header/);
});

test("replays recorded network failure without converting it to live success", async () => {
  const capture = exchange();
  capture.outcome = {
    type: "network-error",
    message: "Recorded connection failure",
  };
  const replay = createExternalHttpReplay([capture]);

  await assert.rejects(send(replay), /Recorded connection failure/);
  replay.assertExhausted();
});

test("rejects missing request and response fields instead of applying HTTP defaults", () => {
  const request = exchange();
  Object.assign(request.request, { method: undefined });
  assert.throws(() => createExternalHttpReplay([request]), /valid raw request/);

  const response = exchange();
  Object.assign(response.outcome, { status: undefined });
  assert.throws(
    () => createExternalHttpReplay([response]),
    /valid raw response/,
  );
});

test("returns malformed captured data unchanged for the real parser to reject", async () => {
  const capture = exchange();
  if (capture.outcome.type === "response") {
    capture.outcome.body = "not json";
  }
  const replay = createExternalHttpReplay([capture]);
  const response = await send(replay);

  await assert.rejects(response.json(), SyntaxError);
  replay.assertExhausted();
});
