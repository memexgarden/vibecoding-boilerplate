import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDatabaseTemplate, type DatabaseTemplate } from "server/testing";
import type { TestProject } from "vitest/node";
import { TEST_OWNER_CREDENTIALS } from "./test-owner.js";

declare module "vitest" {
  export interface ProvidedContext {
    databaseTemplate: DatabaseTemplate;
  }
}

/**
 * Vitest runs this once, before the test files. It writes the migrated owner
 * and signed-in snapshots to a temporary directory and passes their paths to
 * workers, avoiding multi-megabyte IPC payloads per test file.
 */
export async function setup(
  project: TestProject,
): Promise<() => Promise<void>> {
  const snapshotDir = await mkdtemp(join(tmpdir(), "test-db-template-"));
  try {
    project.provide(
      "databaseTemplate",
      await createDatabaseTemplate(TEST_OWNER_CREDENTIALS, { snapshotDir }),
    );
  } catch (error) {
    await rm(snapshotDir, { recursive: true, force: true });
    throw error;
  }
  return async () => {
    await rm(snapshotDir, { recursive: true, force: true });
  };
}
