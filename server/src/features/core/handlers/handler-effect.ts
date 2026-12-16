import { Cause, Effect, Exit } from "effect";
import { HTTPException } from "hono/http-exception";
import type { UnofficialStatusCode } from "hono/utils/http-status";

// Keep client disconnects out of server error logs.
function clientClosed(signal: AbortSignal): HTTPException {
  return new HTTPException(499 as UnofficialStatusCode, {
    cause: signal.reason,
  });
}

// A client disconnect must not interrupt a submitted write. Require the
// request here so every read gets its own signal, including in middleware.
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export async function runHandlerEffect<A, E>(
  effect: Effect.Effect<A, E>,
  request: Request,
): Promise<A> {
  const signal = READ_METHODS.has(request.method) ? request.signal : undefined;
  if (signal?.aborted) {
    throw clientClosed(signal);
  }
  const exit = await Effect.runPromiseExit(effect, { signal });
  if (Exit.isSuccess(exit)) {
    return exit.value;
  }
  if (Cause.hasInterruptsOnly(exit.cause) && signal?.aborted) {
    throw clientClosed(signal);
  }
  throw Cause.squash(exit.cause);
}
