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

/** The commit of the pass of each test file, and the environment of the passes. */
interface SuitePasses {
  environment: string;
  files: Record<string, string>;
}

interface TestPassesRecord {
  version: number;
  suites: Record<IncrementalSuite, SuitePasses>;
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

function emptyRecord(): TestPassesRecord {
  return {
    version: TEST_PASSES_VERSION,
    suites: {
      appTests: { environment: "", files: {} },
      scriptTests: { environment: "", files: {} },
    },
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

function readRecord(file: string): TestPassesRecord {
  if (!existsSync(file)) {
    return emptyRecord();
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (
      !isPlainObject(parsed) ||
      parsed.version !== TEST_PASSES_VERSION ||
      !isPlainObject(parsed.suites)
    ) {
      return emptyRecord();
    }
    const result = emptyRecord();
    for (const suite of ["appTests", "scriptTests"] as const) {
      const saved = parsed.suites[suite];
      if (
        !isPlainObject(saved) ||
        typeof saved.environment !== "string" ||
        !isPlainObject(saved.files)
      ) {
        return emptyRecord();
      }
      result.suites[suite].environment = saved.environment;
      for (const [testFile, sha] of Object.entries(saved.files)) {
        if (typeof sha === "string" && COMMIT_SHA.test(sha)) {
          result.suites[suite].files[testFile] = sha;
        } else {
          return emptyRecord();
        }
      }
    }
    return result;
  } catch {
    return emptyRecord();
  }
}

/** The commit at which each file of the suite passed in this environment. */
export function readTestPasses(
  file: string,
  suite: IncrementalSuite,
  environment: string,
): Record<string, string> {
  const saved = readRecord(file).suites[suite];
  return saved.environment === environment ? saved.files : {};
}

/** Replaces the passes of one suite and keeps those of the other one. */
function writeTestPasses(
  file: string,
  suite: IncrementalSuite,
  passes: SuitePasses,
): void {
  const record = readRecord(file);
  record.suites[suite] = passes;
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(record, null, 2) + "\n");
  renameSync(tmp, file);
}

/** Drops saved passes for files about to run so a failure never keeps an old pass. */
export function dropTestPasses(
  file: string,
  suite: IncrementalSuite,
  dropped: readonly string[],
  environment: string,
): void {
  const files = readTestPasses(file, suite, environment);
  if (!dropped.some((entry) => entry in files)) {
    return;
  }
  for (const entry of dropped) {
    delete files[entry];
  }
  writeTestPasses(file, suite, { environment, files });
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
  const files = readTestPasses(file, suite, environment);
  for (const entry of passed) {
    files[entry] = head;
  }
  for (const entry of failed) {
    delete files[entry];
  }
  writeTestPasses(file, suite, { environment, files });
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
