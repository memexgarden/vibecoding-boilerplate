import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { checkoutPorts } from "../test-checkout-ports.js";

const ports = checkoutPorts(fileURLToPath(new URL(".", import.meta.url)));

/**
 * A browser test runs the built frontend and the test backend on these two
 * origins. They differ on purpose: the page then calls the API on another
 * origin, as it does when the API has a host of its own.
 */
export const FRONTEND_PORT = ports.frontend;
export const BACKEND_PORT = ports.backend;
const BACKEND_LOCK_PORT = ports.backendLock;
export const FRONTEND_ORIGIN = `http://127.0.0.1:${FRONTEND_PORT}`;
export const BACKEND_ORIGIN = `http://127.0.0.1:${BACKEND_PORT}`;

/**
 * Guards BACKEND_PORT across the processes and configs of this checkout, so two
 * of its test backends never bind it at the same time. The OS releases the
 * socket if a process stops.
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
