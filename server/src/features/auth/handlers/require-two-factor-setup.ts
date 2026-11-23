import { createMiddleware } from "hono/factory";
import { AppError } from "../../core/errors/app-error.js";
import type { AuthEnvironment } from "./types.js";

/**
 * Refuse each later route until the account turns on two-factor
 * authentication, when the mode is `required`. Mount it behind
 * `requireSession`, after the routes that an account without it may use.
 */
export function requireTwoFactorSetup() {
  return createMiddleware<AuthEnvironment>(async (context, next) => {
    if (context.get("twoFactor").setupRequired) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "Set up two-factor authentication first",
      });
    }
    await next();
  });
}
