// Runs `scripts/*.test.ts` heaviest-first and supports deterministic
// weight-balanced sharding (`--shard=<index>/<count>`) for CI.
import { execFileSync, spawnSync } from "node:child_process";
import os from "node:os";
import {
  lstatSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractRuntimeSpecifiers,
  resolveSpecifier,
} from "./check-app-test-inputs.ts";
import { loadProjectCiInputs, matchesJobInput } from "./ci-inputs.ts";
import {
  dropTestPasses,
  isCleanWorkingTree,
  isStillAt,
  parseNodeTestEvents,
  planIncrementalSuite,
  readTestPasses,
  recordTestPasses,
  selectAffectedScriptTests,
  testEnvironmentKey,
  testPassesPath,
} from "./incremental-tests.ts";
import { git } from "./template-files.ts";
import {
  resolveLocalWorkers,
  scheduleScript,
  withStallWatch,
} from "./dev-slot.ts";

const TEST_CASE_PATTERN = /\b(?:it|test)\s*\(/g;
const SHARD_PATTERN = /^(\d+)\/(\d+)$/;

export interface ShardSpec {
  index: number;
  count: number;
}

export function parseShard(raw: string): ShardSpec {
  const match = SHARD_PATTERN.exec(raw.trim());
  if (!match) {
    throw new Error(`--shard must be <index>/<count>, got "${raw}".`);
  }
  const index = Number(match[1]);
  const count = Number(match[2]);
  if (!Number.isInteger(index) || !Number.isInteger(count) || count < 1) {
    throw new Error(`--shard count must be at least 1, got "${raw}".`);
  }
  if (index < 1 || index > count) {
    throw new Error(
      `--shard index must be between 1 and ${count}, got "${raw}".`,
    );
  }
  return { index, count };
}

export function estimateScriptTestWeight(filePath: string): number {
  const source = readFileSync(filePath, "utf8");
  const tests = Math.max(1, source.match(TEST_CASE_PATTERN)?.length ?? 0);
  return tests * 2 + Math.ceil(Buffer.byteLength(source, "utf8") / 2000);
}

function resolveScriptBase(
  root: string,
  explicitBase?: string,
): string | undefined {
  if (explicitBase) {
    return explicitBase;
  }
  const target =
    process.env.PROJECT_PUBLISH_ROOT === path.resolve(root) &&
    process.env.PROJECT_PUBLISH_BASE;
  const refs = target ? [target] : ["origin/main", "main"];
  const base = refs
    .map((ref) =>
      git({ root, args: ["merge-base", "HEAD", ref], allowFailure: true }),
    )
    .find((result) => result.status === 0)?.stdout;
  if (!base && target) {
    throw new Error(`Cannot compare scripts with publication base ${target}.`);
  }
  return base;
}

function changedInputs(root: string, explicitBase?: string): Set<string> {
  const base = resolveScriptBase(root, explicitBase);
  if (!base) {
    console.warn(
      "No main branch found. Checking uncommitted changes against HEAD.",
    );
  }
  // Hosted CI counts the same files as inputs of the script tests.
  const project = loadProjectCiInputs(root);
  return new Set(
    [
      ...gitPaths(root, "diff", "--name-only", "--no-renames", base ?? "HEAD"),
      ...gitPaths(root, "ls-files", "--others", "--exclude-standard"),
    ].filter((file) => matchesJobInput("scriptTests", file, project)),
  );
}

function gitPaths(root: string, ...args: string[]) {
  return git({ root, args: [...args, "-z"] })
    .stdout.split("\0")
    .filter(Boolean);
}

/**
 * The changed files outside `scripts/` that a script source reads in this
 * repository. A test counts by each path or folder it names, also in parts as
 * in `path.join(root, "docs", "agents")`. A fixture often names folders of its
 * own temporary repository, so there only a whole file path counts. Other
 * scripts get their root as an argument, so only `../` paths count. A test
 * that finds its files at runtime names them in a `// @reads` comment, with
 * `.` for all files. The comment can name files in `scripts/` too.
 */
function readFiles(
  { file, source, text }: { file: string; source: string; text: string },
  changed: Record<"all" | "outside", ReadonlyMap<string, string[]>>,
) {
  const marked = [...source.matchAll(/^\/\/ @reads (.+)$/gm)]
    .flatMap(([, paths]) => paths!.trim().split(/\s+/))
    .flatMap(
      (name) => changed.all.get(name.replace(/^\.\/(?=.)|\/$/g, "")) ?? [],
    );
  const names: string[] = [];
  const isTest = file.endsWith(".test.ts");
  const isFixture = /fixtures?\.ts$/.test(file);
  const joined = text.replace(/["'`]\s*,\s*["'`]/g, "/");
  for (const [, literal] of `${text}\n${joined}`.matchAll(
    /["'` ]([\w@./*${}-]+)["'` ]/g,
  )) {
    // A bare "." or ".." is a part of a longer path, not the whole repository.
    if (
      /\w/.test(literal!) &&
      (isTest || isFixture || literal!.startsWith("../"))
    ) {
      names.push(literal!);
    }
  }
  const named = names.flatMap((name) => {
    const found = changed.outside.get(
      name
        .replace(/^(?:\.{0,2}\/)+/, "")
        .replace(/\/dist\/(.+)\.js$/, "/src/$1.ts")
        .replace(/\/?[^/]*[*$].*$|\/$/, ""),
    );
    return (found ?? []).filter((match) => !isFixture || name.endsWith(match));
  });
  return [...marked, ...named];
}

/** Maps each changed file and each folder above it to the files it means. */
function filesByName(changed: readonly string[]) {
  const result = new Map([[".", [...changed]]]);
  for (const file of changed) {
    const parts = file.split("/");
    for (const index of parts.keys()) {
      const name = parts.slice(0, index + 1).join("/");
      result.set(name, [...(result.get(name) ?? []), file]);
    }
  }
  return result;
}

const CODE = /\.[cm]?[jt]sx?$/;
const isScript = (file: string) => file.startsWith("scripts/");

/** Adds the files outside `scripts/` that import a changed one. */
function addOutsideImporters(
  root: string,
  changed: Set<string>,
  paths: ReadonlySet<string>,
) {
  const outside = [...changed].filter((file) => !isScript(file));
  if (!outside.some((file) => paths.has(file))) {
    return;
  }
  const importers = new Map<string, string[]>();
  for (const file of paths) {
    const fullPath = path.join(root, file);
    if (isScript(file) || !CODE.test(file) || !isFile(fullPath)) {
      continue;
    }
    for (const ref of extractRuntimeSpecifiers(
      readFileSync(fullPath, "utf8"),
    )) {
      const target = resolveSpecifier(file, ref, paths);
      if (target) {
        importers.set(target, [...(importers.get(target) ?? []), file]);
      }
    }
  }
  const reached = new Set(outside);
  for (const file of reached) {
    for (const importer of importers.get(file) ?? []) {
      reached.add(importer);
      changed.add(importer);
    }
  }
}

function isFile(fullPath: string) {
  return lstatSync(fullPath, { throwIfNoEntry: false })?.isFile() ?? false;
}

function affectedTests(
  root: string,
  tests: readonly string[],
  base?: string,
): string[] {
  const changed = changedInputs(root, base);
  if (!changed.size) {
    return [];
  }
  // A project can leave a test out of the inputs of CI, but CI still runs it.
  const sources = gitPaths(root, "ls-files", "--cached");
  const paths = new Set([...sources, ...changed]);
  addOutsideImporters(root, changed, paths);
  const byName = {
    all: filesByName([...changed]),
    outside: filesByName([...changed].filter((file) => !isScript(file))),
  };
  const texts = new Map<string, { full: string; source: string }>();
  const constants = new Map<string, string>();
  for (const file of sources) {
    const fullPath = path.join(root, file);
    if (
      !isScript(file) ||
      !CODE.test(file) ||
      changed.has(file) ||
      !isFile(fullPath)
    ) {
      continue;
    }
    const full = readFileSync(fullPath, "utf8");
    const source = full
      .replace(/^\s*(?:\/\/|\/?\*).*$/gm, "")
      // Only the users of a shared path constant depend on its file.
      .replace(
        /export const (\w+)\s*=\s*"(scripts\/[^"]+)"/g,
        (_, name: string, ref: string) => {
          constants.set(name, ref);
          return "";
        },
      );
    texts.set(file, { full, source });
  }
  const consumers = new Map<string, Set<string>>();
  for (const [file, { full, source }] of texts) {
    const refs = new Set(extractRuntimeSpecifiers(source));
    // Top-level lists name files as data, but fixtures copy what they list.
    const text = /(?:\.test|fixtures?)\.ts$/.test(file)
      ? source
      : source.replace(/^ {2}(?:"[^"]*"|\w+),$/gm, "");
    // Scripts also read or copy files and start other scripts by path.
    for (const [, ref] of text.matchAll(/["'` ]([\w./-]+\.\w+)["'`]/g)) {
      if (ref) {
        refs.add(ref.startsWith("scripts/") ? ref : "./" + ref);
      }
    }
    for (const read of readFiles({ file, source: full, text }, byName)) {
      refs.add(read);
    }
    for (const [word] of text.matchAll(/\b\w+\b/g)) {
      const ref = constants.get(word);
      if (ref) {
        refs.add(ref);
      }
    }
    for (const ref of refs) {
      const dependency = paths.has(ref)
        ? ref
        : resolveSpecifier(file, ref, paths);
      if (dependency) {
        const users = consumers.get(dependency) ?? new Set<string>();
        users.add(file);
        consumers.set(dependency, users);
      }
    }
  }
  // Set iteration visits new entries once, including through cyclic imports.
  for (const file of changed) {
    for (const user of consumers.get(file) ?? []) {
      changed.add(user);
    }
    if (!file.endsWith(".test.ts")) {
      changed.add(file.replace(/\.[cm]?[jt]s$/, ".test.ts"));
    }
  }
  return tests.filter((test) => changed.has(test));
}

export function selectScriptTests({
  root,
  files,
  affected = false,
  base,
  shard,
}: {
  root: string;
  files?: readonly string[];
  affected?: boolean;
  base?: string;
  shard?: ShardSpec;
}): string[] {
  const discovered =
    files ??
    readdirSync(path.join(root, "scripts"))
      .filter((entry) => entry.endsWith(".test.ts"))
      .toSorted()
      .map((entry) => `scripts/${entry}`);

  const selected = affected
    ? affectedTests(root, discovered, base)
    : discovered;
  const ranked = selected
    .map((file) => ({
      file,
      weight: estimateScriptTestWeight(path.join(root, file)),
    }))
    // The path breaks a tie so every CI shard makes the exact same split.
    .toSorted((a, b) => b.weight - a.weight || (a.file < b.file ? -1 : 1));

  if (!shard) {
    return ranked.map((item) => item.file);
  }
  const bins = Array.from({ length: shard.count }, () => ({
    weight: 0,
    files: [] as string[],
  }));
  for (const { file, weight } of ranked) {
    const smallest = bins.reduce((least, current) =>
      current.weight < least.weight ? current : least,
    );
    smallest.weight += weight;
    smallest.files.push(file);
  }
  return bins[shard.index - 1]!.files;
}

// On macOS /usr/bin/git starts the Xcode tool selector on every call.
// Resolve it once. Keep custom Git installations and all other tools intact.
function testEnvironment() {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // A test that invokes run-script-tests.ts inherits NODE_TEST_CONTEXT from
  // the outer node --test runner, which suppresses custom test reporters.
  delete env.NODE_TEST_CONTEXT;
  // It is for this run, not for a check that one of the tests starts.
  delete env.PR_READY_FRESH;
  if (
    process.platform !== "darwin" ||
    execFileSync("/bin/sh", ["-c", "command -v git"], {
      encoding: "utf8",
    }).trim() !== "/usr/bin/git"
  ) {
    return env;
  }
  const gitPath = execFileSync("/usr/bin/xcrun", ["--find", "git"], {
    encoding: "utf8",
  }).trim();
  const bin = mkdtempSync(path.join(os.tmpdir(), "script-git-"));
  process.on("exit", () => rmSync(bin, { recursive: true, force: true }));
  symlinkSync(gitPath, path.join(bin, "git"));
  return { ...env, PATH: `${bin}${path.delimiter}${env.PATH}` };
}

function parseCli(argv: readonly string[]): {
  affected: boolean;
  fresh: boolean;
  shard: ShardSpec | undefined;
  extraArgs: string[];
  explicitFiles: string[];
} {
  let shard: ShardSpec | undefined;
  let affected = false;
  let fresh = false;
  const extraArgs: string[] = [];
  const explicitFiles: string[] = [];
  const args = argv[0] === "--" ? argv.slice(1) : argv;

  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "--affected") {
      affected = true;
      continue;
    }
    if (arg === "--fresh") {
      fresh = true;
      continue;
    }
    if (arg === "--shard") {
      const next = args[index + 1];
      if (!next) {
        throw new Error("--shard requires a <index>/<count> value.");
      }
      shard = parseShard(next);
      index++;
      continue;
    }
    if (arg.startsWith("--shard=")) {
      shard = parseShard(arg.slice("--shard=".length));
      continue;
    }
    if (arg.startsWith("-")) {
      extraArgs.push(arg);
      continue;
    }
    explicitFiles.push(arg);
  }
  if (affected && (shard || explicitFiles.length)) {
    throw new Error(
      "--affected cannot be combined with a shard or explicit files.",
    );
  }
  return { affected, fresh, shard, extraArgs, explicitFiles };
}

function rankByWeight(root: string, files: readonly string[]): string[] {
  return files
    .map((file) => ({
      file,
      weight: estimateScriptTestWeight(path.join(root, file)),
    }))
    .toSorted((a, b) => b.weight - a.weight || (a.file < b.file ? -1 : 1))
    .map((item) => item.file);
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  scheduleScript(process.env.npm_lifecycle_event || "test-scripts");
  const root = fileURLToPath(new URL("..", import.meta.url));
  let parsed: ReturnType<typeof parseCli>;
  try {
    parsed = parseCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  // Windows may pass a literal glob through the package script.
  if (parsed.explicitFiles[0] === "lint/*.test.ts") {
    parsed.explicitFiles.splice(
      0,
      1,
      ...readdirSync(path.join(root, "lint"))
        .filter((entry) => entry.endsWith(".test.ts"))
        .map((entry) => `lint/${entry}`),
    );
  }

  let selected: string[];
  let incrementalHead: string | undefined;
  let passesFile: string | undefined;
  const environment = testEnvironmentKey(root);
  const useIncremental =
    parsed.affected &&
    process.env.CI !== "true" &&
    !parsed.shard &&
    // Other options, such as --test-name-pattern, can leave out tests of a file.
    parsed.extraArgs.every((arg) =>
      /^--test-(?:concurrency|reporter)(?:=|$)/.test(arg),
    );

  if (useIncremental) {
    const mergeBase = resolveScriptBase(root);
    const cleanTree = isCleanWorkingTree(root);
    const headResult = git({
      root,
      args: ["rev-parse", "HEAD"],
      allowFailure: true,
    });
    const head = headResult.status === 0 ? headResult.stdout : "";
    const fresh = parsed.fresh || process.env.PR_READY_FRESH === "1";
    const allTests = readdirSync(path.join(root, "scripts"))
      .filter((entry) => entry.endsWith(".test.ts"))
      .toSorted()
      .map((entry) => `scripts/${entry}`);
    if (mergeBase && head) {
      passesFile = testPassesPath(root);
      const savedPasses = readTestPasses(
        passesFile,
        "scriptTests",
        environment,
      );
      const plan = planIncrementalSuite({
        root,
        head,
        mergeBase,
        fresh,
        cleanTree,
        savedPasses,
        selectSince: (fromRef) =>
          selectAffectedScriptTests({
            root,
            fromRef,
            ...(cleanTree ? { toRef: head } : {}),
            allTests,
            selectScripts: (base) =>
              selectScriptTests({ root, affected: true, base }),
          }),
      });
      selected = rankByWeight(root, plan.toRun);
      if (cleanTree) {
        incrementalHead = head;
      }
      const skipNote =
        plan.skipped.length > 0
          ? ` (${plan.skipped.length} passed already)`
          : "";
      console.log(
        `Affected script tests${skipNote}:`,
        selected.join(", ") || "none",
      );
    } else {
      selected = selectScriptTests({ root, affected: true });
      console.log("Affected script tests:", selected.join(", ") || "none");
    }
  } else {
    selected = selectScriptTests({
      root,
      affected: parsed.affected,
      ...(parsed.explicitFiles.length > 0
        ? { files: parsed.explicitFiles }
        : {}),
      ...(parsed.shard ? { shard: parsed.shard } : {}),
    });
    if (parsed.affected) {
      console.log("Affected script tests:", selected.join(", ") || "none");
    }
  }

  if (selected.length === 0) {
    process.exit(0);
  }
  const hasExplicitConcurrency = parsed.extraArgs.some(
    (arg) =>
      arg === "--test-concurrency" || arg.startsWith("--test-concurrency="),
  );
  const localWorkers = resolveLocalWorkers();
  const concurrencyArgs =
    !hasExplicitConcurrency && localWorkers !== undefined
      ? [`--test-concurrency=${localWorkers}`]
      : [];
  const hasExplicitReporter = parsed.extraArgs.some(
    (arg) => arg === "--test-reporter" || arg.startsWith("--test-reporter="),
  );
  const recordResults = Boolean(
    incrementalHead && passesFile && !hasExplicitReporter,
  );
  let eventsDir: string | undefined;
  let eventsFile: string | undefined;
  const reporterArgs: string[] = [];
  // Also when another reporter hides the results: a failure must not keep a pass.
  if (incrementalHead && passesFile) {
    dropTestPasses(passesFile, "scriptTests", selected, environment);
  }
  if (recordResults) {
    eventsDir = mkdtempSync(path.join(os.tmpdir(), "script-test-events-"));
    eventsFile = path.join(eventsDir, "events.jsonl");
    const reporter = fileURLToPath(
      new URL("./node-test-results-reporter.mjs", import.meta.url),
    );
    reporterArgs.push(
      "--test-reporter=spec",
      "--test-reporter-destination=stdout",
      `--test-reporter=${reporter}`,
      `--test-reporter-destination=${eventsFile}`,
    );
  }
  const exitCode = await withStallWatch(() => {
    const result = spawnSync(
      process.execPath,
      [
        "--test",
        ...concurrencyArgs,
        ...reporterArgs,
        ...parsed.extraArgs,
        ...selected,
      ],
      { cwd: root, stdio: "inherit", env: testEnvironment() },
    );
    if (result.error) {
      console.error(result.error.message);
      return 1;
    }
    return result.status ?? 1;
  }, "run-script-tests");
  if (recordResults && passesFile && incrementalHead && eventsFile) {
    try {
      const outcomes = parseNodeTestEvents(eventsFile, {
        root,
        expectedFiles: selected,
        exitCode,
      });
      if (outcomes.reliable && isStillAt(root, incrementalHead)) {
        recordTestPasses(passesFile, "scriptTests", {
          passed: outcomes.passed,
          failed: outcomes.failed,
          head: incrementalHead,
          environment,
        });
      }
    } finally {
      if (eventsDir) {
        rmSync(eventsDir, { recursive: true, force: true });
      }
    }
  }
  process.exit(exitCode);
}
