import { Hono } from "hono";
import { z } from "zod";
import type { BackendLogic } from "../../core/types.js";
import type { RequestEnvironment } from "../../core/handlers/types.js";
import { validator } from "../../core/handlers/validator.js";
import { applySessionCookies } from "./session-cookies.js";

const signInSchema = z.object({
  email: z.string().trim().pipe(z.email()),
  password: z.string().min(1, "Enter your password"),
});

const secondFactorSchema = z.object({
  method: z.enum(["totp", "backupCode"]),
  code: z.string().trim().min(1, "Enter the code").max(32),
  trustDevice: z.boolean().default(false),
});

interface SessionHandlerProps {
  logic: Pick<BackendLogic, "authSession">;
}

export function createSessionHandlers({ logic }: SessionHandlerProps) {
  return (
    new Hono<RequestEnvironment>()
      .post("/", validator("json", signInSchema), async (context) => {
        const outcome = await logic.authSession.signIn({
          ...context.req.valid("json"),
          requestHeaders: context.req.raw.headers,
          clientAddress: context.get("clientAddress"),
        });
        applySessionCookies(context, outcome.responseHeaders);
        if ("secondFactorRequired" in outcome) {
          return context.json({ secondFactorRequired: true as const });
        }
        return context.json({ user: outcome.user });
      })
      // The second step of a sign-in. The cookie of the first step names the
      // account, so this route has no session.
      .post(
        "/second-factor",
        validator("json", secondFactorSchema),
        async (context) => {
          const { user, responseHeaders } =
            await logic.authSession.verifySecondFactor({
              ...context.req.valid("json"),
              requestHeaders: context.req.raw.headers,
              clientAddress: context.get("clientAddress"),
            });
          applySessionCookies(context, responseHeaders);
          return context.json({ user });
        },
      )
      .delete("/", async (context) => {
        const { responseHeaders } = await logic.authSession.signOut({
          requestHeaders: context.req.raw.headers,
          clientAddress: context.get("clientAddress"),
        });
        applySessionCookies(context, responseHeaders);
        return context.body(null, 204);
      })
  );
}
