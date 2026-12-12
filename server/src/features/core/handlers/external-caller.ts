import { createMiddleware } from "hono/factory";
import { AppError } from "../errors/app-error.js";

/**
 * Marks a route that another service calls, such as a webhook, and that no
 * browser calls. No client cache sees its response, so the route contract
 * test does not ask it for a change envelope, and the route needs no entry in
 * `noCacheRoutes`. A browser sends `Origin` with each write, so the marker
 * refuses a request with an `Origin` header, and the exemption stays true.
 */
export const externalCaller = createMiddleware(async (context, next) => {
  if (context.req.header("origin") !== undefined) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "A browser cannot call this route",
    });
  }
  await next();
});
