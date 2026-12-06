import { createServer } from "node:net";

/**
 * A browser test runs the built frontend and the test backend on these two
 * origins. They differ on purpose: the page then calls the API on another
 * origin, as it does when the API has a host of its own.
 */
export const FRONTEND_PORT = 43110;
export const BACKEND_PORT = 43120;
const BACKEND_LOCK_PORT = 43121;
export const FRONTEND_ORIGIN = `http://127.0.0.1:${FRONTEND_PORT}`;
export const BACKEND_ORIGIN = `http://127.0.0.1:${BACKEND_PORT}`;

/**
 * Serialize test backends on BACKEND_PORT across Playwright workers so static
 * browser specs can run in parallel without port collisions. The OS releases
 * the socket automatically if a worker exits unexpectedly.
 */
export async function acquireBackendPortLock(): Promise<() => Promise<void>> {
  while (true) {
    const server = createServer();
    const acquired = await new Promise<boolean>((resolve, reject) => {
      server.once("error", (error: NodeJS.ErrnoException) => {
        if (error.code === "EADDRINUSE") {
          resolve(false);
        } else {
          reject(error);
        }
      });
      server.listen(BACKEND_LOCK_PORT, "127.0.0.1", () => resolve(true));
    });
    if (acquired) {
      return () =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        });
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
