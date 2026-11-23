import { Hono } from "hono";
import { z } from "zod";
import type { BackendLogic } from "../../core/types.js";
import type { RequestEnvironment } from "../../core/handlers/types.js";
import { validator } from "../../core/handlers/validator.js";
import { applySessionCookies } from "./session-cookies.js";
import type { AuthEnvironment } from "./types.js";

const passwordSchema = z.object({
  password: z.string().min(1, "Enter your password"),
});

const codeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6 digits from the app"),
});

interface TwoFactorEnvironment {
  Variables: AuthEnvironment["Variables"] & RequestEnvironment["Variables"];
}

interface TwoFactorHandlerProps {
  logic: Pick<BackendLogic, "authTwoFactor">;
}

/**
 * The caller's own authenticator app and backup codes. Mount it behind the
 * session gate. These routes check no access, so an account that must still
 * set up two-factor authentication reaches them.
 */
export function createTwoFactorHandlers({ logic }: TwoFactorHandlerProps) {
  return new Hono<TwoFactorEnvironment>()
    .post("/setup", validator("json", passwordSchema), async (context) => {
      const setup = await logic.authTwoFactor.startSetup({
        ...context.req.valid("json"),
        requestHeaders: context.req.raw.headers,
        clientAddress: context.get("clientAddress"),
      });
      return context.json(setup);
    })
    .post("/setup/confirm", validator("json", codeSchema), async (context) => {
      const { responseHeaders } = await logic.authTwoFactor.confirmSetup({
        ...context.req.valid("json"),
        requestHeaders: context.req.raw.headers,
        clientAddress: context.get("clientAddress"),
      });
      // The SDK replaces the session when it turns two-factor authentication on.
      applySessionCookies(context, responseHeaders);
      return context.body(null, 204);
    })
    .post(
      "/backup-codes",
      validator("json", passwordSchema),
      async (context) => {
        const codes = await logic.authTwoFactor.replaceBackupCodes({
          ...context.req.valid("json"),
          requestHeaders: context.req.raw.headers,
          clientAddress: context.get("clientAddress"),
        });
        return context.json(codes);
      },
    );
}
