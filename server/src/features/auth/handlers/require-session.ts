import { Effect } from "effect";
import { createMiddleware } from "hono/factory";
import type { BackendLogic, BackendServices } from "../../core/types.js";
import { AppError } from "../../core/errors/app-error.js";
import { runHandlerEffect } from "../../core/handlers/handler-effect.js";
import type { AuthEnvironment } from "./types.js";

export function requireSession({
  services,
  logic,
}: {
  services: Pick<BackendServices, "auth">;
  logic: Pick<BackendLogic, "authAccess" | "authTwoFactor">;
}) {
  return createMiddleware<AuthEnvironment>(async (context, next) => {
    // Better Auth cannot cancel a session lookup. Discard its result when
    // a read disconnects so the next handler never starts.
    const auth = await runHandlerEffect(
      Effect.tryPromise({
        try: () =>
          services.auth.getSession({
            headers: context.req.raw.headers,
          }),
        // This gate has no answer, so it must not refuse the caller. A 401 here
        // signs the user out during a database fault. The request log records
        // the 503, as for each `AppError`.
        catch: (error) =>
          new AppError({
            code: "UNAVAILABLE",
            message: "The service is not available. Try again later.",
            cause: error,
          }),
      }),
      context.req.raw,
    );
    if (!auth) {
      throw new AppError({
        code: "UNAUTHENTICATED",
        message: "Sign in to continue",
      });
    }

    if (!logic.authAccess.isAllowed({ user: auth.user })) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "This account does not have access",
      });
    }

    context.set("auth", auth);
    context.set("twoFactor", logic.authTwoFactor.stateOf({ auth }));
    await next();
  });
}
