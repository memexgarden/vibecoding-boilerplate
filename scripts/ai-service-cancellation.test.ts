import assert from "node:assert/strict";
import test from "node:test";
import { createEvalAIService } from "../server/dist/features/core/evals/index.js";
import { RecordingAIService } from "../server/dist/features/core/evals/recording-ai-service.js";
import { ReplayAIService } from "../server/dist/features/core/evals/replay-ai-service.js";
import { AnthropicAIService } from "../server/dist/features/ai/services/anthropic-ai-service.js";
import { FakeAIService } from "../server/dist/features/ai/services/fake-ai-service.js";
import type { ModelRequest } from "../server/dist/features/ai/services/types.js";

type TestRole = "extraction";

function createRequest(purpose = "extractTitle"): ModelRequest<TestRole> {
  return {
    purpose,
    role: "extraction",
    system: "Extract the title",
    content: [{ type: "text", text: "A note" }],
    schema: { type: "object" },
    maxTokens: 100,
  };
}

function createOkResponse(output: Record<string, unknown>): Response {
  return new Response(
    JSON.stringify({
      model: "contract-model",
      content: [{ type: "text", text: JSON.stringify(output) }],
      usage: { input_tokens: 7, output_tokens: 5 },
    }),
    {
      status: 200,
      headers: { "content-type": "application/json" },
    },
  );
}

function createHeldFetch() {
  const started = Promise.withResolvers<void>();
  let calls = 0;
  let observedSignal: AbortSignal | undefined;
  let abortEventFired = false;

  const fetch: typeof globalThis.fetch = (_input, init) => {
    calls += 1;
    const signal = init?.signal ?? undefined;
    assert.ok(signal instanceof AbortSignal);
    observedSignal = signal;
    started.resolve();
    return new Promise<Response>((_resolve, reject) => {
      if (signal.aborted) {
        abortEventFired = true;
        reject(signal.reason);
        return;
      }
      signal.addEventListener(
        "abort",
        () => {
          abortEventFired = true;
          reject(signal.reason);
        },
        { once: true },
      );
    });
  };

  return {
    fetch,
    started: started.promise,
    getCalls: () => calls,
    getObservedSignal: () => observedSignal,
    getAbortEventFired: () => abortEventFired,
  };
}

test("ordinary Anthropic calls succeed with or without a signal and omit signal from the request body", async () => {
  const seenBodies: Record<string, unknown>[] = [];
  const seenSignals: AbortSignal[] = [];
  const fetch: typeof globalThis.fetch = (_input, init) => {
    const signal = init?.signal;
    assert.ok(signal instanceof AbortSignal);
    assert.equal(signal.aborted, false);
    seenSignals.push(signal);
    const body = init?.body;
    assert.ok(typeof body === "string");
    seenBodies.push(JSON.parse(body) as Record<string, unknown>);
    return Promise.resolve(createOkResponse({ title: "A note" }));
  };
  const service = new AnthropicAIService<TestRole>({
    apiKey: "test-only-placeholder",
    baseUrl: "https://api.anthropic.com",
    models: { extraction: "contract-model" },
    fetch,
  });

  const withoutSignal = await service.generate(createRequest());
  const controller = new AbortController();
  const withSignal = await service.generate(createRequest(), {
    signal: controller.signal,
  });

  assert.deepEqual(withoutSignal, {
    output: { title: "A note" },
    model: "contract-model",
    inputTokens: 7,
    outputTokens: 5,
  });
  assert.deepEqual(withSignal, withoutSignal);
  assert.equal(controller.signal.aborted, false);
  assert.equal(seenSignals.length, 2);
  assert.equal(seenBodies.length, 2);
  const firstBody = seenBodies[0];
  assert.ok(firstBody);
  assert.deepEqual(firstBody, seenBodies[1]);
  assert.equal("signal" in firstBody, false);
});

test("pre-aborted caller signal stops before fetch and does not wrap cancellation as a model error", async () => {
  let fetchCalls = 0;
  const fetch: typeof globalThis.fetch = () => {
    fetchCalls += 1;
    return Promise.resolve(createOkResponse({ title: "Unexpected" }));
  };
  const service = new AnthropicAIService<TestRole>({
    apiKey: null,
    baseUrl: "https://api.anthropic.com",
    models: { extraction: "contract-model" },
    fetch,
  });

  const defaultController = new AbortController();
  defaultController.abort();
  await assert.rejects(
    service.generate(createRequest(), { signal: defaultController.signal }),
    (error: unknown) =>
      error === defaultController.signal.reason &&
      error instanceof DOMException &&
      error.name === "AbortError",
  );

  const customReason = new Error("caller cancelled");
  const customController = new AbortController();
  customController.abort(customReason);
  await assert.rejects(
    service.generate(createRequest(), { signal: customController.signal }),
    (error: unknown) => error === customReason,
  );

  assert.equal(fetchCalls, 0);
});

test("in-flight caller abort reaches injected fetch without wrapping cancellation", async () => {
  const held = createHeldFetch();
  const service = new AnthropicAIService<TestRole>({
    apiKey: "test-only-placeholder",
    baseUrl: "https://api.anthropic.com",
    models: { extraction: "contract-model" },
    fetch: held.fetch,
  });
  const controller = new AbortController();
  const reason = new Error("stop request");

  const pending = service.generate(createRequest(), {
    signal: controller.signal,
  });
  await held.started;
  const fetchSignal = held.getObservedSignal();
  assert.ok(fetchSignal);
  assert.equal(fetchSignal.aborted, false);

  controller.abort(reason);

  await assert.rejects(pending, (error: unknown) => error === reason);
  assert.equal(held.getCalls(), 1);
  assert.equal(held.getAbortEventFired(), true);
  assert.equal(fetchSignal.aborted, true);
  assert.equal(fetchSignal.reason, reason);
});

test("abort during response body read rejects with caller reason instead of an HTTP error", async () => {
  const reading = Promise.withResolvers<void>();
  const fetch: typeof globalThis.fetch = (_input, init) => {
    const signal = init?.signal ?? undefined;
    assert.ok(signal instanceof AbortSignal);
    const response = new Response("upstream failure", { status: 500 });
    return Promise.resolve(
      Object.assign(response, {
        text: () =>
          new Promise<string>((_resolve, reject) => {
            reading.resolve();
            if (signal.aborted) {
              reject(signal.reason);
              return;
            }
            signal.addEventListener(
              "abort",
              () => {
                reject(signal.reason);
              },
              { once: true },
            );
          }),
      }),
    );
  };
  const service = new AnthropicAIService<TestRole>({
    apiKey: "test-only-placeholder",
    baseUrl: "https://api.anthropic.com",
    models: { extraction: "contract-model" },
    fetch,
  });
  const controller = new AbortController();

  const pending = service.generate(createRequest(), {
    signal: controller.signal,
  });
  await reading.promise;
  controller.abort();

  await assert.rejects(
    pending,
    (error: unknown) =>
      error === controller.signal.reason &&
      error instanceof DOMException &&
      error.name === "AbortError",
  );
});

test("deadline timeout aborts ordinary calls and combines safely with an active caller signal", async (context) => {
  // AbortSignal.timeout does not keep the Node event loop alive.
  const guard = setTimeout(() => {}, 5000);
  context.after(() => clearTimeout(guard));
  const ordinaryHeld = createHeldFetch();
  const ordinaryService = new AnthropicAIService<TestRole>({
    apiKey: "test-only-placeholder",
    baseUrl: "https://api.anthropic.com",
    models: { extraction: "contract-model" },
    timeoutMs: 20,
    fetch: ordinaryHeld.fetch,
  });
  await assert.rejects(
    ordinaryService.generate(createRequest()),
    (error: unknown) =>
      error instanceof DOMException && error.name === "TimeoutError",
  );
  assert.equal(ordinaryHeld.getAbortEventFired(), true);
  assert.equal(ordinaryHeld.getObservedSignal()?.aborted, true);

  const combinedHeld = createHeldFetch();
  const combinedService = new AnthropicAIService<TestRole>({
    apiKey: "test-only-placeholder",
    baseUrl: "https://api.anthropic.com",
    models: { extraction: "contract-model" },
    timeoutMs: 20,
    fetch: combinedHeld.fetch,
  });
  const caller = new AbortController();
  await assert.rejects(
    combinedService.generate(createRequest(), { signal: caller.signal }),
    (error: unknown) =>
      error instanceof DOMException && error.name === "TimeoutError",
  );
  assert.equal(combinedHeld.getAbortEventFired(), true);
  assert.equal(combinedHeld.getObservedSignal()?.aborted, true);
  assert.equal(caller.signal.aborted, false);
});

test("FakeAIService honors pre-abort and in-flight abort and never stores signal in requests", async () => {
  const fake = new FakeAIService<TestRole>();
  let answerCalls = 0;
  fake.answer("extractTitle", () => {
    answerCalls += 1;
    return { title: "Fake title" };
  });
  fake.stopAnswering();

  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(
    fake.generate(createRequest(), { signal: aborted.signal }),
    (error: unknown) => error === aborted.signal.reason,
  );
  assert.equal(fake.requests.length, 0);
  assert.equal(answerCalls, 0);

  fake.startAnswering();
  const active = new AbortController();
  const answer = await fake.generate(createRequest(), {
    signal: active.signal,
  });
  assert.deepEqual(answer.output, { title: "Fake title" });
  assert.equal(fake.requests.length, 1);
  const recordedRequest = fake.requests[0];
  assert.ok(recordedRequest);
  assert.equal("signal" in recordedRequest, false);
  assert.deepEqual(structuredClone(fake.requests), [createRequest()]);

  const gate = Promise.withResolvers<{ title: string }>();
  const started = Promise.withResolvers<void>();
  fake.answer("slow", () => {
    started.resolve();
    return gate.promise;
  });
  const inFlight = new AbortController();
  const pending = fake.generate(createRequest("slow"), {
    signal: inFlight.signal,
  });
  await started.promise;
  inFlight.abort();
  await assert.rejects(
    pending,
    (error: unknown) => error === inFlight.signal.reason,
  );
  gate.resolve({ title: "Late" });
});

test("eval recording and replay wrappers forward abort and keep signal out of recorded calls and hashes", async () => {
  const held = createHeldFetch();
  const anthropic = new AnthropicAIService<TestRole>({
    apiKey: "test-only-placeholder",
    baseUrl: "https://api.anthropic.com",
    models: { extraction: "contract-model" },
    fetch: held.fetch,
  });
  const replay = new ReplayAIService(anthropic, {
    cached: { title: "Recorded" },
  });
  const recording = new RecordingAIService(replay);

  const preAborted = new AbortController();
  preAborted.abort();
  await assert.rejects(
    recording.generate(createRequest("cached"), { signal: preAborted.signal }),
    (error: unknown) => error === preAborted.signal.reason,
  );
  await assert.rejects(
    recording.generate(createRequest("live"), { signal: preAborted.signal }),
    (error: unknown) => error === preAborted.signal.reason,
  );
  assert.equal(held.getCalls(), 0);
  assert.equal(recording.calls.length, 0);

  const inFlight = new AbortController();
  const pending = recording.generate(createRequest("live"), {
    signal: inFlight.signal,
  });
  await held.started;
  inFlight.abort();
  await assert.rejects(
    pending,
    (error: unknown) => error === inFlight.signal.reason,
  );
  await recording.settle();
  assert.equal(held.getAbortEventFired(), true);
  assert.equal(recording.calls.length, 0);

  const evalService = createEvalAIService<TestRole>({
    kind: "scripted",
    answers: {
      extractTitle: () => ({ title: "Scripted" }),
    },
  });
  await evalService.ai.generate(createRequest());
  const active = new AbortController();
  await evalService.ai.generate(createRequest(), { signal: active.signal });
  assert.equal(evalService.calls.length, 2);
  const firstCall = evalService.calls[0];
  const secondCall = evalService.calls[1];
  assert.ok(firstCall);
  assert.ok(secondCall);
  assert.equal(firstCall.promptHash, secondCall.promptHash);
  assert.equal(firstCall.requestHash, secondCall.requestHash);
  assert.equal("signal" in secondCall, false);
  assert.equal(JSON.stringify(evalService.calls).includes("signal"), false);
});
