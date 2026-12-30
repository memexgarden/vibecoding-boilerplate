// Per-file incremental test selection and runner for local app tests (Vitest,
// both projects) and script tests. Reuses the import and literal-path rules
// from check-app-test-inputs.ts and ci-suite-inputs.ts. Whenever the selector
// is not sure (config, lockfile, shared setup, unknown file, non-ancestor pass
// commit, or dirty tree), it runs more rather than less.
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  extractRuntimeSpecifiers,
  resolveSpecifier,
} from "./check-app-test-inputs.ts";
import {
  loadProjectCiInputs,
  matchesJobInput,
  matchesRule,
  readGitEntries,
  type ProjectCiInputs,
  type StageEntry,
} from "./ci-inputs.ts";
import {
  dropTestPasses,
  parseVitestJsonReport,
  readTestPasses,
  recordTestPasses,
  testEnvironmentKey,
  testPassesPath,
} from "./incremental-test-store.ts";
import { fail, git } from "./template-files.ts";

export {
  dropTestPasses,
  parseNodeTestEvents,
  parseVitestJsonReport,
  readTestPasses,
  recordTestPasses,
  testEnvironmentKey,
  testPassesPath,
} from "./incremental-test-store.ts";

export interface TestSelection {
  full: boolean;
  reason?: string;
  tests: string[];
}

export interface SkippedTestFile {
  file: string;
  commit: string;
}

export interface IncrementalSuitePlan {
  branchTests: string[];
  toRun: string[];
  skipped: SkippedTestFile[];
  full: boolean;
  reason?: string;
}

const TIMINGS_REPORTER = "./build/vitest-timings.ts";
const COMMIT_SHA = /^[0-9a-f]{40}$/;
const APP_TEST_PATTERN = /^client\/src\/.*\.test\.tsx?$/;
const UNIT_TEST_PATTERN = /\.unit\.test\.tsx?$/;
const BROWSER_TESTS_PREFIX = "client/src/features/core/tests/browser/";
const GLOBAL_SETUP = "client/src/features/core/tests/global-setup.ts";
const CODE_FILE = /\.[cm]?[jt]sx?$/;
const REGULAR_MODE = /^100(?:644|755)$/;
const CONFIG_OR_DOTFILE =
  /(?:^|\/)(?:package\.json|pnpm-[^/]+|tsconfig[^/]*\.json|[^/]+\.config\.[cm]?[jt]s|\.[^/]+)$/;
// An import whose argument is not one complete string, such as
// `./${name}.js` or "./" + name. No edge can name what it loads.
const COMPUTED_IMPORT =
  /\b(?:import|require)\s*\((?!\s*(?:"[^"\n]*"|'[^'\n]*'|`[^`$]*`)\s*[,)])/;

const APP_FULL_FILES = new Set([
  ".github/workflows/ci.yml",
  ".github/actions/find-markers/action.yml",
  "scripts/ci-inputs.ts",
  "scripts/ci-suite-inputs.ts",
  "scripts/check-app-test-inputs.ts",
  "scripts/ci-inputs.project.json",
  "scripts/incremental-tests.ts",
  "scripts/incremental-test-store.ts",
  "scripts/pr-ready-checks.ts",
  ".nvmrc",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "tsconfig.base.json",
]);

const SCRIPT_FULL_FILES = new Set([
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "tsconfig.base.json",
  ".nvmrc",
  "scripts/tsconfig.json",
  "scripts/run-script-tests.ts",
  "scripts/ci-inputs.ts",
  "scripts/ci-inputs.project.json",
  "scripts/check-app-test-inputs.ts",
  "scripts/incremental-tests.ts",
  "scripts/incremental-test-store.ts",
  "scripts/node-test-results-reporter.mjs",
]);

export function isCleanWorkingTree(root: string): boolean {
  const status = git({
    root,
    args: ["status", "--porcelain"],
    allowFailure: true,
  });
  return status.status === 0 && status.stdout.length === 0;
}

/** Whether the files are still those of `head`, also after a commit during a run. */
export function isStillAt(root: string, head: string): boolean {
  const current = git({
    root,
    args: ["rev-parse", "HEAD"],
    allowFailure: true,
  });
  return (
    current.status === 0 && current.stdout === head && isCleanWorkingTree(root)
  );
}

export function isAncestorCommit(
  root: string,
  ancestor: string,
  descendant: string,
): boolean {
  return (
    git({
      root,
      args: ["merge-base", "--is-ancestor", ancestor, descendant],
      allowFailure: true,
    }).status === 0
  );
}

function listChangedFiles(
  root: string,
  fromRef: string,
  toRef?: string,
): string[] | undefined {
  const args = toRef
    ? ["diff", "--name-only", "--no-renames", "-z", fromRef, toRef]
    : ["diff", "--name-only", "--no-renames", "-z", fromRef];
  const diff = git({ root, args, allowFailure: true });
  if (diff.status !== 0) {
    return undefined;
  }
  const files = new Set(diff.stdout.split("\0").filter(Boolean));
  if (!toRef) {
    const untracked = git({
      root,
      args: ["ls-files", "--others", "--exclude-standard", "-z"],
      allowFailure: true,
    });
    if (untracked.status === 0) {
      for (const file of untracked.stdout.split("\0").filter(Boolean)) {
        files.add(file);
      }
    }
  }
  return [...files].toSorted();
}

export function isAppTestFile(file: string): boolean {
  return APP_TEST_PATTERN.test(file) && !file.startsWith(BROWSER_TESTS_PREFIX);
}

export function discoverAppTests(root: string): string[] {
  return readGitEntries(root)
    .map(({ file }) => file)
    .filter(isAppTestFile)
    .toSorted();
}

function stemOf(file: string): string {
  return file.replace(/(?:\/index)?\.(?:[cm]?[jt]sx?|json)$/, "");
}

function isRegularExistingFile(fullPath: string): boolean {
  const stat = lstatSync(fullPath, { throwIfNoEntry: false });
  return Boolean(stat?.isFile() && !stat.isSymbolicLink());
}

function buildAppDependencyGraph({
  root,
  entries,
  extraPaths,
  project,
}: {
  root: string;
  entries: readonly StageEntry[];
  extraPaths: readonly string[];
  project: ProjectCiInputs;
}) {
  const tracked = new Set([...entries.map(({ file }) => file), ...extraPaths]);
  const regular = new Set(
    entries
      .filter(({ mode }) => REGULAR_MODE.test(mode))
      .map(({ file }) => file),
  );
  const consumers = new Map<string, Set<string>>();
  const dynamicFiles = new Set<string>();

  const addEdge = (from: string, target: string) => {
    let users = consumers.get(target);
    if (!users) {
      users = new Set();
      consumers.set(target, users);
    }
    users.add(from);
  };

  for (const { file } of entries) {
    if (!matchesJobInput("appTests", file, project)) {
      continue;
    }
    if (isAppTestFile(file) && !UNIT_TEST_PATTERN.test(file)) {
      if (tracked.has(GLOBAL_SETUP)) {
        addEdge(file, GLOBAL_SETUP);
      }
    }
    if (!regular.has(file) || !CODE_FILE.test(file)) {
      continue;
    }
    const fullPath = path.join(root, file);
    if (!isRegularExistingFile(fullPath)) {
      continue;
    }
    const source = readFileSync(fullPath, "utf8");
    const stripped = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    if (COMPUTED_IMPORT.test(stripped)) {
      dynamicFiles.add(file);
    }
    const names = new Set(extractRuntimeSpecifiers(source));
    for (const [, literal] of source.matchAll(/["'`]([^"'\s`]+)["'`]/g)) {
      if (literal) {
        names.add(literal);
      }
    }
    for (const specifier of names) {
      names.add(specifier.replace(/[?#].*$/, ""));
    }
    for (const name of names) {
      const target = resolveSpecifier(file, name, tracked);
      if (target) {
        addEdge(file, target);
      }
      if (tracked.has(name)) {
        addEdge(file, name);
      }
      if (tracked.has(`client/${name}`)) {
        addEdge(file, `client/${name}`);
      }
    }
  }

  return { consumers, dynamicFiles };
}

/**
 * Selects Vitest test files affected by `changed` files between `beforeEntries`
 * and `entries`. Falls back to `{ full: true }` whenever the selector is not sure.
 */
export function selectAffectedAppTestsForChanges({
  root,
  entries,
  beforeEntries,
  changed,
  project = loadProjectCiInputs(root),
}: {
  root: string;
  entries: readonly StageEntry[];
  beforeEntries: readonly StageEntry[];
  changed: readonly string[];
  project?: ProjectCiInputs;
}): TestSelection {
  const allTests = entries
    .map(({ file }) => file)
    .filter(isAppTestFile)
    .toSorted();
  if (allTests.length === 0) {
    return { full: true, reason: "no app tests found", tests: [] };
  }
  const full = (reason: string): TestSelection => ({
    full: true,
    reason,
    tests: allTests,
  });
  // Before the filter below, because it leaves out most files in `scripts/`.
  const configuration = changed.find((file) => APP_FULL_FILES.has(file));
  if (configuration) {
    return full(`${configuration} configures all app tests`);
  }
  const changedInputs = changed.filter((file) =>
    matchesJobInput("appTests", file, project),
  );
  if (changedInputs.length === 0) {
    return { full: false, tests: [] };
  }

  const headMap = new Map(entries.map((entry) => [entry.file, entry]));
  const beforeMap = new Map(beforeEntries.map((entry) => [entry.file, entry]));
  const stems = new Map<string, number>();
  for (const { file } of entries) {
    const stem = stemOf(file);
    if (stem !== file) {
      stems.set(stem, (stems.get(stem) ?? 0) + 1);
    }
  }

  for (const file of changedInputs) {
    if (CONFIG_OR_DOTFILE.test(file)) {
      return full(`${file} configures all app tests`);
    }
    if (file.startsWith("client/build/")) {
      return full(`${file} changes the Vite test build`);
    }
    if (project.include?.appTests?.some((rule) => matchesRule(rule, file))) {
      return full(`${file} is in project include.appTests`);
    }
    if (/\s/.test(file)) {
      return full(`${file} has whitespace in its path`);
    }
    const before = beforeMap.get(file);
    const after = headMap.get(file);
    if (
      (before && !REGULAR_MODE.test(before.mode)) ||
      (after && !REGULAR_MODE.test(after.mode)) ||
      (before && after && before.mode !== after.mode)
    ) {
      return full(`${file} is not a regular file or changed mode`);
    }
    if (
      (!before || !after) &&
      (stems.get(stemOf(file)) ?? 0) > (after ? 1 : 0)
    ) {
      return full(`${file} shares an import stem with another file`);
    }
  }

  const { consumers, dynamicFiles } = buildAppDependencyGraph({
    root,
    entries,
    extraPaths: changedInputs,
    project,
  });
  for (const file of changedInputs) {
    if (!isAppTestFile(file) && !(consumers.get(file)?.size ?? 0)) {
      return full(`no test graph entry names ${file}`);
    }
  }

  const reached = new Set<string>([...changedInputs, ...dynamicFiles]);
  for (const node of reached) {
    for (const user of consumers.get(node) ?? []) {
      reached.add(user);
    }
  }
  const selected = allTests.filter((file) => reached.has(file));
  return { full: false, tests: selected };
}

/**
 * Selects Vitest test files affected by changes from `fromRef` to `toRef`
 * (or the working tree when `toRef` is omitted). Falls back to `{ full: true }`
 * whenever the selector is not sure.
 */
export function selectAffectedAppTests({
  root,
  fromRef,
  toRef,
  project = loadProjectCiInputs(root),
}: {
  root: string;
  fromRef: string;
  toRef?: string;
  project?: ProjectCiInputs;
}): TestSelection {
  const entries = readGitEntries(root, toRef);
  const allTests = entries
    .map(({ file }) => file)
    .filter(isAppTestFile)
    .toSorted();
  if (allTests.length === 0) {
    return { full: true, reason: "no app tests found", tests: [] };
  }
  if (toRef && !isAncestorCommit(root, fromRef, toRef)) {
    return {
      full: true,
      reason: "base commit is not an ancestor",
      tests: allTests,
    };
  }
  const changed = listChangedFiles(root, fromRef, toRef);
  if (changed === undefined) {
    return { full: true, reason: "could not diff changes", tests: allTests };
  }
  return selectAffectedAppTestsForChanges({
    root,
    entries,
    beforeEntries: readGitEntries(root, fromRef),
    changed,
    project,
  });
}

/**
 * Selects script test files affected by changes from `fromRef` to `toRef`
 * (or the working tree when `toRef` is omitted), reusing `selectScripts`.
 */
export function selectAffectedScriptTests({
  root,
  fromRef,
  toRef,
  allTests,
  selectScripts,
}: {
  root: string;
  fromRef: string;
  toRef?: string;
  allTests: readonly string[];
  selectScripts: (base: string) => string[];
}): TestSelection {
  const full = (reason: string): TestSelection => ({
    full: true,
    reason,
    tests: [...allTests],
  });
  if (toRef && !isAncestorCommit(root, fromRef, toRef)) {
    return full("pass commit is not an ancestor");
  }
  const changed = listChangedFiles(root, fromRef, toRef);
  if (changed === undefined) {
    return full("could not diff changes");
  }
  for (const file of changed) {
    if (SCRIPT_FULL_FILES.has(file)) {
      return full(`${file} affects all script tests`);
    }
  }
  return { full: false, tests: selectScripts(fromRef) };
}

/**
 * Plans which test files of a suite must run at `head` given per-file passes
 * saved from earlier commits. Reuses the exact same `selectSince` selector on
 * `<pass commit>..HEAD` for each saved pass.
 */
export function planIncrementalSuite({
  root,
  head,
  mergeBase,
  fresh,
  cleanTree,
  savedPasses,
  selectSince,
}: {
  root: string;
  head: string;
  mergeBase: string;
  fresh: boolean;
  cleanTree: boolean;
  savedPasses: Readonly<Record<string, string>>;
  selectSince: (fromRef: string) => TestSelection;
}): IncrementalSuitePlan {
  const branch = selectSince(mergeBase);
  const branchTests = branch.tests;
  if (branchTests.length === 0) {
    return {
      branchTests: [],
      toRun: [],
      skipped: [],
      full: branch.full,
      ...(branch.reason ? { reason: branch.reason } : {}),
    };
  }
  if (fresh || !cleanTree || !COMMIT_SHA.test(head)) {
    return {
      branchTests,
      toRun: [...branchTests],
      skipped: [],
      full: branch.full,
      reason: fresh
        ? "fresh run"
        : !cleanTree
          ? "working tree is dirty"
          : "unknown HEAD",
    };
  }

  const commits = new Set<string>();
  for (const file of branchTests) {
    const commit = savedPasses[file];
    if (commit) {
      commits.add(commit);
    }
  }
  const byCommit = new Map<string, TestSelection>();
  const editedSince = new Map<string, Set<string>>();
  for (const commit of commits) {
    if (commit === head) {
      byCommit.set(commit, { full: false, tests: [] });
    } else if (!isAncestorCommit(root, commit, head)) {
      byCommit.set(commit, {
        full: true,
        reason: "pass commit is not an ancestor",
        tests: branchTests,
      });
    } else {
      byCommit.set(commit, selectSince(commit));
      editedSince.set(
        commit,
        new Set(listChangedFiles(root, commit, head) ?? branchTests),
      );
    }
  }

  const toRun: string[] = [];
  const skipped: SkippedTestFile[] = [];
  for (const file of branchTests) {
    const commit = savedPasses[file];
    if (!commit) {
      toRun.push(file);
      continue;
    }
    const since = byCommit.get(commit);
    if (
      !since ||
      since.full ||
      since.tests.includes(file) ||
      // A project can leave a test file out of the CI inputs that select tests.
      editedSince.get(commit)?.has(file)
    ) {
      toRun.push(file);
    } else {
      skipped.push({ file, commit });
    }
  }
  return {
    branchTests,
    toRun,
    skipped,
    full: branch.full && skipped.length === 0,
    ...(branch.reason ? { reason: branch.reason } : {}),
  };
}

/** Runs only the remaining affected Vitest files and updates per-file passes. */
export function runIncrementalAppTests({
  root,
  head,
  mergeBase,
  fresh,
  runPnpm,
  runPnpmStatus,
  onFailure = fail,
}: {
  root: string;
  head: string;
  mergeBase: string | undefined;
  fresh: boolean;
  runPnpm: (args: string[], env?: NodeJS.ProcessEnv) => void;
  runPnpmStatus?:
    ((args: string[], env?: NodeJS.ProcessEnv) => number) | undefined;
  onFailure?: ((message: string) => never) | undefined;
}): { skipped: boolean; command: string } {
  const allAppTests = discoverAppTests(root);
  if (allAppTests.length === 0 || !mergeBase) {
    runPnpm(["run", "test:app"]);
    return { skipped: false, command: "pnpm run test:app" };
  }
  const project = loadProjectCiInputs(root);
  const cleanTree = isCleanWorkingTree(root);
  const passesFile = testPassesPath(root);
  const environment = testEnvironmentKey(root);
  const savedPasses = readTestPasses(passesFile, environment).suites.appTests;
  const plan = planIncrementalSuite({
    root,
    head,
    mergeBase,
    fresh,
    cleanTree,
    savedPasses,
    selectSince: (fromRef) =>
      selectAffectedAppTests({
        root,
        fromRef,
        ...(cleanTree ? { toRef: head } : {}),
        project,
      }),
  });
  if (plan.toRun.length === 0) {
    console.log(
      plan.skipped.length > 0
        ? `Skipping pnpm run test:app (all ${plan.skipped.length} affected app test files passed already).`
        : "Skipping pnpm run test:app (no affected app test files).",
    );
    return { skipped: true, command: "pnpm run test:app" };
  }
  const skipNote =
    plan.skipped.length > 0 ? ` (${plan.skipped.length} passed already)` : "";
  const reasonNote = plan.reason ? ` [${plan.reason}]` : "";
  console.log(
    `App tests: running ${plan.toRun.length} of ${plan.branchTests.length} affected file(s)${skipNote}${reasonNote}.`,
  );
  if (cleanTree) {
    dropTestPasses(passesFile, "appTests", plan.toRun, environment);
  }
  const reportDir = mkdtempSync(path.join(os.tmpdir(), "app-test-results-"));
  const reportFile = path.join(reportDir, "vitest-results.json");
  const clientFiles = plan.toRun.map((file) => file.slice("client/".length));
  const args = [
    "run",
    "test:app",
    "--reporter=default",
    "--reporter=json",
    `--outputFile=${reportFile}`,
    // Reporters of the command line replace those of client/vite.config.ts.
    ...(existsSync(path.join(root, "client", TIMINGS_REPORTER))
      ? [`--reporter=${TIMINGS_REPORTER}`]
      : []),
    ...clientFiles,
  ];
  let status = 0;
  try {
    if (runPnpmStatus) {
      status = runPnpmStatus(args);
    } else {
      runPnpm(args);
    }
    if (cleanTree && isStillAt(root, head)) {
      if (existsSync(reportFile)) {
        const outcomes = parseVitestJsonReport(reportFile, {
          root,
          expectedFiles: plan.toRun,
          exitCode: status,
        });
        if (outcomes.reliable) {
          recordTestPasses(passesFile, "appTests", {
            passed: outcomes.passed,
            failed: outcomes.failed,
            head,
            environment,
          });
        }
      } else if (status === 0) {
        recordTestPasses(passesFile, "appTests", {
          passed: plan.toRun,
          failed: [],
          head,
          environment,
        });
      }
    }
  } finally {
    rmSync(reportDir, { recursive: true, force: true });
  }
  // It can end the process, which would leave the folder behind.
  if (status !== 0) {
    onFailure(`pnpm ${args.join(" ")} failed.`);
  }
  return { skipped: false, command: "pnpm run test:app" };
}
