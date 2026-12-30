// Persistent per-file test pass store and structured report parsers for
// incremental local app tests (Vitest) and script tests (node --test).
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
export const TEST_PASSES_VERSION = 1;

export type IncrementalSuite = "appTests" | "scriptTests";

export interface TestPassesRecord {
  version: number;
  nodeVersion: string;
  suites: Record<IncrementalSuite, Record<string, string>>;
}

export interface ParsedTestOutcomes {
  passed: string[];
  failed: string[];
  reliable: boolean;
}

const COMMIT_SHA = /^[0-9a-f]{40}$/;

function emptyRecord(nodeVersion = process.version): TestPassesRecord {
  return {
    version: TEST_PASSES_VERSION,
    nodeVersion,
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
  { nodeVersion = process.version }: { nodeVersion?: string } = {},
): TestPassesRecord {
  if (!existsSync(file)) {
    return emptyRecord(nodeVersion);
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (
      !isPlainObject(parsed) ||
      parsed.version !== TEST_PASSES_VERSION ||
      parsed.nodeVersion !== nodeVersion ||
      !isPlainObject(parsed.suites)
    ) {
      return emptyRecord(nodeVersion);
    }
    const result = emptyRecord(nodeVersion);
    for (const suite of ["appTests", "scriptTests"] as const) {
      const entries = parsed.suites[suite];
      if (!isPlainObject(entries)) {
        return emptyRecord(nodeVersion);
      }
      for (const [testFile, sha] of Object.entries(entries)) {
        if (typeof sha === "string" && COMMIT_SHA.test(sha)) {
          result.suites[suite][testFile] = sha;
        } else {
          return emptyRecord(nodeVersion);
        }
      }
    }
    return result;
  } catch {
    return emptyRecord(nodeVersion);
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
  options?: { nodeVersion?: string },
): void {
  if (files.length === 0) {
    return;
  }
  const record = readTestPasses(file, options);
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
    nodeVersion = process.version,
  }: {
    passed: readonly string[];
    failed: readonly string[];
    head: string;
    nodeVersion?: string;
  },
): void {
  const record = readTestPasses(file, { nodeVersion });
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
      const event = JSON.parse(line) as { type?: unknown; file?: unknown };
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
        event.type === "pass" &&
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
