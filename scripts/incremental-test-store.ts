// Persistent per-file test pass store and structured report parsers for
// incremental local app tests (Vitest) and script tests (node --test).
import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { git } from "./template-files.ts";

export const TEST_PASSES_FILE = "pr-ready-test-passes.json";
export const TEST_PASSES_VERSION = 2;

export type IncrementalSuite = "appTests" | "scriptTests";

export interface TestPassesRecord {
  version: number;
  environment: string;
  suites: Record<IncrementalSuite, Record<string, string>>;
}

export interface ParsedTestOutcomes {
  passed: string[];
  failed: string[];
  reliable: boolean;
}

const COMMIT_SHA = /^[0-9a-f]{40}$/;
const ENVIRONMENT_NAME =
  /^(?:NODE_ENV|NODE_OPTIONS|TZ|LANG|LC_ALL|DATABASE_URL|VITE_.+)$/;

/**
 * What can change a test result without a change in Git: Node, the installed
 * dependencies and the variables that tests read. It is a hash, so the file
 * never holds a value of a variable.
 */
export function testEnvironmentKey(
  root: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  // pnpm writes the lockfile of what it installed here.
  const installed = path.join(root, "node_modules/.pnpm/lock.yaml");
  const inputs = [
    process.version,
    process.platform,
    process.arch,
    existsSync(installed) ? readFileSync(installed, "utf8") : "",
    Object.entries(env)
      .filter(([name]) => ENVIRONMENT_NAME.test(name))
      .toSorted(([a], [b]) => (a < b ? -1 : 1)),
  ];
  return createHash("sha256").update(JSON.stringify(inputs)).digest("hex");
}

function emptyRecord(environment: string): TestPassesRecord {
  return {
    version: TEST_PASSES_VERSION,
    environment,
    suites: { appTests: {}, scriptTests: {} },
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function testPassesPath(root: string): string {
  const rel = git({
    root,
    args: ["rev-parse", "--git-path", TEST_PASSES_FILE],
  }).stdout;
  return path.resolve(root, rel);
}

export function readTestPasses(
  file: string,
  environment: string,
): TestPassesRecord {
  if (!existsSync(file)) {
    return emptyRecord(environment);
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (
      !isPlainObject(parsed) ||
      parsed.version !== TEST_PASSES_VERSION ||
      parsed.environment !== environment ||
      !isPlainObject(parsed.suites)
    ) {
      return emptyRecord(environment);
    }
    const result = emptyRecord(environment);
    for (const suite of ["appTests", "scriptTests"] as const) {
      const entries = parsed.suites[suite];
      if (!isPlainObject(entries)) {
        return emptyRecord(environment);
      }
      for (const [testFile, sha] of Object.entries(entries)) {
        if (typeof sha === "string" && COMMIT_SHA.test(sha)) {
          result.suites[suite][testFile] = sha;
        } else {
          return emptyRecord(environment);
        }
      }
    }
    return result;
  } catch {
    return emptyRecord(environment);
  }
}

export function writeTestPasses(file: string, record: TestPassesRecord): void {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(record, null, 2) + "\n");
  renameSync(tmp, file);
}

/** Drops saved passes for files about to run so a failure never keeps an old pass. */
export function dropTestPasses(
  file: string,
  suite: IncrementalSuite,
  files: readonly string[],
  environment: string,
): void {
  if (files.length === 0) {
    return;
  }
  const record = readTestPasses(file, environment);
  let changed = false;
  for (const entry of files) {
    if (entry in record.suites[suite]) {
      delete record.suites[suite][entry];
      changed = true;
    }
  }
  if (changed) {
    writeTestPasses(file, record);
  }
}

export function recordTestPasses(
  file: string,
  suite: IncrementalSuite,
  {
    passed,
    failed,
    head,
    environment,
  }: {
    passed: readonly string[];
    failed: readonly string[];
    head: string;
    environment: string;
  },
): void {
  const record = readTestPasses(file, environment);
  for (const entry of passed) {
    record.suites[suite][entry] = head;
  }
  for (const entry of failed) {
    delete record.suites[suite][entry];
  }
  writeTestPasses(file, record);
}

function realPath(file: string): string {
  const abs = path.resolve(file);
  try {
    return realpathSync(abs);
  } catch {
    return abs;
  }
}

function toRepoRelative(file: string, realRoot: string): string {
  if (!file) {
    return "";
  }
  const rel = path.isAbsolute(file)
    ? path.relative(realRoot, realPath(file))
    : file;
  return rel.split(path.sep).join("/");
}

export function parseVitestJsonReport(
  reportFile: string,
  {
    root,
    expectedFiles,
    exitCode,
  }: { root: string; expectedFiles: readonly string[]; exitCode: number },
): ParsedTestOutcomes {
  const expected = new Set(expectedFiles);
  if (!existsSync(reportFile)) {
    return { passed: [], failed: [...expectedFiles], reliable: false };
  }
  try {
    const parsed = JSON.parse(readFileSync(reportFile, "utf8")) as {
      success?: unknown;
      testResults?: { name?: unknown; status?: unknown }[];
    };
    if (!Array.isArray(parsed.testResults)) {
      return { passed: [], failed: [...expectedFiles], reliable: false };
    }
    const realRoot = realPath(root);
    const passed = new Set<string>();
    const failed = new Set<string>();
    let unknownFailed = false;
    for (const entry of parsed.testResults) {
      const rel =
        typeof entry.name === "string"
          ? toRepoRelative(entry.name, realRoot)
          : "";
      if (entry.status === "passed") {
        if (expected.has(rel) && !failed.has(rel)) {
          passed.add(rel);
        }
      } else {
        if (expected.has(rel)) {
          failed.add(rel);
          passed.delete(rel);
        } else {
          unknownFailed = true;
        }
      }
    }
    // If Vitest exited non-zero without naming a failed expected file (such as
    // a globalSetup or unhandled worker crash), do not record any pass.
    if (unknownFailed || (exitCode !== 0 && failed.size === 0)) {
      return { passed: [], failed: [...expectedFiles], reliable: false };
    }
    if (exitCode === 0 && parsed.success !== true) {
      return { passed: [], failed: [...expectedFiles], reliable: false };
    }
    return {
      passed: [...passed].toSorted(),
      failed: [...failed].toSorted(),
      reliable: true,
    };
  } catch {
    return { passed: [], failed: [...expectedFiles], reliable: false };
  }
}

export function parseNodeTestEvents(
  eventsFile: string,
  {
    root,
    expectedFiles,
    exitCode,
  }: { root: string; expectedFiles: readonly string[]; exitCode: number },
): ParsedTestOutcomes {
  const expected = new Set(expectedFiles);
  if (!existsSync(eventsFile)) {
    return { passed: [], failed: [...expectedFiles], reliable: false };
  }
  const realRoot = realPath(root);
  const passed = new Set<string>();
  const failed = new Set<string>();
  let unknownFailed = false;
  try {
    const lines = readFileSync(eventsFile, "utf8")
      .split("\n")
      .filter((line) => line.trim().length > 0);
    for (const line of lines) {
      const event = JSON.parse(line) as {
        type?: unknown;
        file?: unknown;
        success?: unknown;
      };
      const rel =
        typeof event.file === "string"
          ? toRepoRelative(event.file, realRoot)
          : "";
      if (event.type === "fail") {
        if (expected.has(rel)) {
          failed.add(rel);
          passed.delete(rel);
        } else {
          unknownFailed = true;
        }
      } else if (
        // Node sends the summary of a file only after the whole file ran. A
        // passed test alone can come from a file that was interrupted.
        event.type === "summary" &&
        event.success === true &&
        expected.has(rel) &&
        !failed.has(rel)
      ) {
        passed.add(rel);
      }
    }
  } catch {
    return { passed: [], failed: [...expectedFiles], reliable: false };
  }
  if (unknownFailed || (exitCode !== 0 && failed.size === 0)) {
    return { passed: [], failed: [...expectedFiles], reliable: false };
  }
  if (exitCode === 0) {
    for (const file of expectedFiles) {
      if (!failed.has(file)) {
        passed.add(file);
      }
    }
  }
  return {
    passed: [...passed].toSorted(),
    failed: [...failed].toSorted(),
    reliable: true,
  };
}
