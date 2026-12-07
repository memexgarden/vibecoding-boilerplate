import type { Browser, Page } from "@playwright/test";
import {
  createDatabaseTemplate,
  startTestBackendServer,
  type DatabaseTemplate,
} from "server/testing";
import { TEST_OWNER_CREDENTIALS } from "../test-owner.js";
import {
  acquireBackendPortLock,
  BACKEND_PORT,
  FRONTEND_ORIGIN,
} from "./origins.js";

/** The headers that let the page read an answer that a test writes for the API. */
export const CROSS_ORIGIN_HEADERS = {
  "access-control-allow-origin": FRONTEND_ORIGIN,
  "access-control-allow-credentials": "true",
};

let cachedTemplate: Promise<DatabaseTemplate> | null = null;

function databaseTemplate(): Promise<DatabaseTemplate> {
  if (!cachedTemplate) {
    cachedTemplate = createDatabaseTemplate(TEST_OWNER_CREDENTIALS);
  }
  return cachedTemplate;
}

/** One backend with one database serves one page for a whole test file. */
export async function startVisit({ browser }: { browser: Browser }) {
  const template = await databaseTemplate();
  const releaseLock = await acquireBackendPortLock();
  let server: Awaited<ReturnType<typeof startTestBackendServer>> | null = null;
  let page: Page | null = null;
  try {
    server = await startTestBackendServer({
      template,
      port: BACKEND_PORT,
      trustedOrigins: [FRONTEND_ORIGIN],
    });
    page = await browser.newPage({ baseURL: FRONTEND_ORIGIN });
  } catch (error) {
    if (page) {
      await page.close();
    }
    if (server) {
      await server.close();
    }
    await releaseLock();
    throw error;
  }
  /** Errors that no code caught. Normal use must not cause one. */
  const uncaughtErrors: Error[] = [];
  page.on("pageerror", (error) => uncaughtErrors.push(error));
  const activePage = page;
  const activeServer = server;
  return {
    page: activePage,
    uncaughtErrors,
    end: async () => {
      try {
        await activePage.close();
      } finally {
        try {
          await activeServer.close();
        } finally {
          await releaseLock();
        }
      }
    },
  };
}

export async function signIn({ page }: { page: Page }) {
  await page.getByLabel("Email").fill(TEST_OWNER_CREDENTIALS.email);
  await page.getByLabel("Password").fill(TEST_OWNER_CREDENTIALS.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}
