/* oxlint-disable no-empty-pattern -- Playwright reads the fixtures that a fixture needs from its first parameter, so a fixture that needs none has an empty pattern. */

// The Playwright documentation names the second parameter of a fixture `use`.
// Here it is `provide`, because lint takes `use` for the React hook.

import { expect, test as base } from "@playwright/test";
import {
  createDatabaseTemplate,
  startTestBackendServer,
  type DatabaseTemplate,
} from "server/testing";
import { TEST_OWNER_CREDENTIALS } from "../test-owner.js";
import {
  acquireBackendPortLock,
  BACKEND_ORIGIN,
  BACKEND_PORT,
  FRONTEND_ORIGIN,
} from "./origins.js";

export interface BrowserTestOptions {
  /** Sign the owner in before the test starts. Defaults to true. */
  authenticated: boolean;
  /**
   * Who can have an account. Defaults to the mode that the project runs in.
   * In `openSignUp` mode, a visitor can sign up, and the owner is one user
   * among others.
   */
  accountMode: "singleOwner" | "openSignUp";
  /**
   * Start a test backend for this test. When false, requests to BACKEND_ORIGIN
   * are aborted so the page cannot reach another worker's backend.
   */
  needsBackend: boolean;
}

interface BrowserTestFixtures {
  /** The email, name, and password of the owner account. */
  owner: typeof TEST_OWNER_CREDENTIALS;
}

/**
 * The `test` function of the Playwright build checks and screen captures.
 * Each backend test gets its own backend, with a database that holds only the
 * owner account, and a page that has not opened the app yet. Set the options
 * with `test.use()`.
 */
export const test = base.extend<BrowserTestOptions & BrowserTestFixtures>({
  authenticated: [true, { option: true }],
  accountMode: ["singleOwner", { option: true }],
  needsBackend: [true, { option: true }],
  owner: async ({}, provide) => {
    await provide(TEST_OWNER_CREDENTIALS);
  },
  page: async (
    { page, authenticated, accountMode, needsBackend },
    provide,
    testInfo,
  ) => {
    const uncaughtErrors: Error[] = [];
    page.on("pageerror", (error) => uncaughtErrors.push(error));

    if (!needsBackend) {
      // Static specs run alongside backend workers on BACKEND_PORT, so block
      // background API probes (such as AuthGlobalPlugin) from hitting another
      // worker's server.
      await page.route(`${BACKEND_ORIGIN}/**`, (route) =>
        route.abort("connectionrefused"),
      );
      await provide(page);
      expect(
        uncaughtErrors,
        "Normal use must not cause an error that no code caught",
      ).toEqual([]);
      return;
    }

    const template = await workerDatabaseTemplate(testInfo.workerIndex);
    const releaseLock = await acquireBackendPortLock();
    let server: Awaited<ReturnType<typeof startTestBackendServer>> | null =
      null;
    try {
      server = await startTestBackendServer({
        template,
        port: BACKEND_PORT,
        trustedOrigins: [FRONTEND_ORIGIN],
        accountMode,
      });
      if (authenticated) {
        // The request shares the page's cookies. Signing in through the API
        // keeps every other test independent of the sign-in page.
        const signIn = await page.request.post(
          `${BACKEND_ORIGIN}/api/session`,
          {
            data: TEST_OWNER_CREDENTIALS,
          },
        );
        if (!signIn.ok()) {
          throw new Error(`Test owner sign-in failed: ${signIn.status()}`);
        }
      }

      await provide(page);

      // Closing the backend ends the page's open requests, and an error from
      // that is not part of the test.
      const errorsDuringTest = [...uncaughtErrors];
      await server.close();
      server = null;
      expect(
        errorsDuringTest,
        "Normal use must not cause an error that no code caught",
      ).toEqual([]);
    } finally {
      try {
        if (server) {
          await server.close();
        }
      } finally {
        await releaseLock();
      }
    }
  },
});

const templatesByWorker = new Map<number, Promise<DatabaseTemplate>>();

// Migrating a database and hashing the owner's password takes more than a
// second, so each worker caches one template on demand and skips it for static specs.
function workerDatabaseTemplate(
  workerIndex: number,
): Promise<DatabaseTemplate> {
  let template = templatesByWorker.get(workerIndex);
  if (!template) {
    template = createDatabaseTemplate(TEST_OWNER_CREDENTIALS);
    templatesByWorker.set(workerIndex, template);
  }
  return template;
}
