import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { readGitEntries } from "./ci-inputs.ts";
import {
  discoverAppTests,
  dropTestPasses,
  parseNodeTestEvents,
  parseVitestJsonReport,
  planIncrementalSuite,
  readTestPasses,
  recordTestPasses,
  selectAffectedAppTests,
  selectAffectedAppTestsForChanges,
  selectAffectedScriptTests,
  testPassesPath,
} from "./incremental-tests.ts";
import { runLocalCiCheck } from "./pr-ready-checks.ts";
import { selectScriptTests } from "./run-script-tests.ts";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const gitEnv: NodeJS.ProcessEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.test",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.test",
};

function makeAppRepo(t: TestContext) {
  const root = mkdtempSync(path.join(os.tmpdir(), "inc-app-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const runGit = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      env: gitEnv,
      encoding: "utf8",
    }).trim();
  const write = (rel: string, content: string) => {
    const full = path.join(root, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  };
  const commit = (message: string) => {
    runGit("add", "-A");
    runGit("commit", "-qm", message, "--no-gpg-sign");
    return runGit("rev-parse", "HEAD");
  };

  runGit("init", "-q", "-b", "main");
  write("package.json", '{"name":"app"}\n');
  write("pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  write("client/vite.config.ts", "export default {};\n");
  write(
    "client/src/features/core/tests/global-setup.ts",
    "export const s = 1;\n",
  );
  write(
    "common/src/math.ts",
    "export const add = (a: number, b: number) => a + b;\n",
  );
  write(
    "client/src/features/a/logic.ts",
    'import { add } from "@app/common/math.js";\nexport const a = () => add(1, 2);\n',
  );
  write("client/src/features/b/logic.ts", "export const b = () => 2;\n");
  write(
    "client/src/features/a/a.unit.test.ts",
    'import { a } from "./logic.js";\nexport const t = a;\n',
  );
  write(
    "client/src/features/b/b.test.ts",
    'import { b } from "./logic.js";\nexport const t = b;\n',
  );
  write("lint/api-route-lists.json", '{"noCacheRoutes":[]}\n');
  write(
    "client/src/features/core/tests/routes.test.ts",
    'import { readFileSync } from "node:fs";\nexport const r = () => readFileSync("lint/api-route-lists.json", "utf8");\n',
  );
  const main = commit("init");
  runGit("update-ref", "refs/remotes/origin/main", main);
  runGit("switch", "-qc", "feature/work");
  return { root, runGit, write, commit, main };
}

test("app test selector selects only affected unit/application tests and falls back to full when unsure", (t) => {
  const { root, runGit, write, commit, main } = makeAppRepo(t);
  const all = [
    "client/src/features/a/a.unit.test.ts",
    "client/src/features/b/b.test.ts",
    "client/src/features/core/tests/routes.test.ts",
  ];

  // Editing feature A logic selects only A's unit test.
  write(
    "client/src/features/a/logic.ts",
    'import { add } from "@app/common/math.js";\nexport const a = () => add(2, 2);\n',
  );
  let head = commit("edit a");
  assert.deepEqual(
    selectAffectedAppTests({ root, fromRef: main, toRef: head }),
    {
      full: false,
      tests: ["client/src/features/a/a.unit.test.ts"],
    },
  );

  // Editing data file read by routes.test.ts selects only routes.test.ts.
  runGit("reset", "--hard", main);
  write(
    "lint/api-route-lists.json",
    '{"noCacheRoutes":[{"route":"POST /x","reason":"y"}]}\n',
  );
  head = commit("edit route list");
  assert.deepEqual(
    selectAffectedAppTests({ root, fromRef: main, toRef: head }),
    {
      full: false,
      tests: ["client/src/features/core/tests/routes.test.ts"],
    },
  );

  // Editing global-setup.ts selects all application tests, skipping pure unit tests.
  runGit("reset", "--hard", main);
  write(
    "client/src/features/core/tests/global-setup.ts",
    "export const s = 2;\n",
  );
  head = commit("edit global setup");
  assert.deepEqual(
    selectAffectedAppTests({ root, fromRef: main, toRef: head }),
    {
      full: false,
      tests: [
        "client/src/features/b/b.test.ts",
        "client/src/features/core/tests/routes.test.ts",
      ],
    },
  );

  // Editing config, lockfile, package.json, or an unknown file falls back to full.
  for (const [file, content] of [
    ["package.json", '{"name":"app","version":"2"}\n'],
    ["pnpm-lock.yaml", "lockfileVersion: '9.1'\n"],
    ["client/vite.config.ts", "export default { test: {} };\n"],
    ["client/src/features/unknown/orphan.ts", "export const orphan = 1;\n"],
  ] as const) {
    runGit("reset", "--hard", main);
    write(file, content);
    head = commit(`edit ${file}`);
    const sel = selectAffectedAppTests({ root, fromRef: main, toRef: head });
    assert.equal(sel.full, true, file);
    assert.deepEqual(sel.tests, all, file);
  }

  // Deleting an imported module still selects the test that imports it.
  runGit("reset", "--hard", main);
  rmSync(path.join(root, "client/src/features/b/logic.ts"));
  head = commit("delete b logic");
  const deleted = selectAffectedAppTests({ root, fromRef: main, toRef: head });
  assert.equal(deleted.full, false);
  assert.deepEqual(deleted.tests, ["client/src/features/b/b.test.ts"]);

  // Dynamic import(expr) forces affected tests using that module to run.
  runGit("reset", "--hard", main);
  write(
    "client/src/features/b/logic.ts",
    "export const b = (m: string) => import(m);\n",
  );
  const withDynamic = commit("dynamic import in b");
  write(
    "client/src/features/a/logic.ts",
    'import { add } from "@app/common/math.js";\nexport const a = () => add(9, 9);\n',
  );
  head = commit("edit a after dynamic b");
  const dynSel = selectAffectedAppTests({
    root,
    fromRef: withDynamic,
    toRef: head,
  });
  assert.equal(dynSel.full, false);
  assert.deepEqual(dynSel.tests, [
    "client/src/features/a/a.unit.test.ts",
    "client/src/features/b/b.test.ts",
  ]);
});

test("incremental app tests reuse untouched passes across fix commits, drop failed passes, and respect fresh/dirty/non-ancestor", (t) => {
  const { root, write, commit, main } = makeAppRepo(t);
  const passesFile = testPassesPath(root);

  // Commit 1 touches both feature A and feature B.
  write(
    "client/src/features/a/logic.ts",
    'import { add } from "@app/common/math.js";\nexport const a = () => add(1, 3);\n',
  );
  write("client/src/features/b/logic.ts", "export const b = () => 3;\n");
  const c1 = commit("touch a and b");

  const ran: string[][] = [];
  const runCheck = (
    head: string,
    {
      fresh = false,
      outcomes,
    }: { fresh?: boolean; outcomes?: Record<string, "passed" | "failed"> } = {},
  ) =>
    runLocalCiCheck({
      root,
      head,
      reusable: {},
      fresh,
      runPnpm: (args) => {
        ran.push(args);
      },
      runPnpmStatus: (args) => {
        ran.push(args);
        const outArg = args.find((a) => a.startsWith("--outputFile="));
        if (outArg && outcomes) {
          const outFile = outArg.slice("--outputFile=".length);
          const files = args.filter((a) => a.startsWith("src/"));
          const testResults = files.map((f) => {
            const rel = `client/${f}`;
            return {
              name: path.join(root, rel),
              status: outcomes[rel] ?? "passed",
            };
          });
          const failed = testResults.some((r) => r.status !== "passed");
          writeFileSync(
            outFile,
            JSON.stringify({
              success: !failed,
              numFailedTestSuites: testResults.filter(
                (r) => r.status !== "passed",
              ).length,
              testResults,
            }),
          );
          return failed ? 1 : 0;
        }
        return 0;
      },
      onFailure: (message) => {
        throw new Error(message);
      },
      onProgress: () => {},
    });

  // First run: A passes, B fails -> A is saved at c1, B is NOT saved.
  let failed = false;
  try {
    runCheck(c1, {
      outcomes: {
        "client/src/features/a/a.unit.test.ts": "passed",
        "client/src/features/b/b.test.ts": "failed",
      },
    });
  } catch {
    failed = true;
  }
  assert.equal(failed, true);
  assert.deepEqual(readTestPasses(passesFile).suites.appTests, {
    "client/src/features/a/a.unit.test.ts": c1,
  });

  // Commit 2 fixes only B -> only B runs; A is skipped as already passed at c1.
  write("client/src/features/b/logic.ts", "export const b = () => 4;\n");
  const c2 = commit("fix b");
  ran.length = 0;
  runCheck(c2, {
    outcomes: { "client/src/features/b/b.test.ts": "passed" },
  });
  const appCall = ran.find((args) => args[1] === "test:app");
  assert.ok(appCall);
  assert.deepEqual(
    appCall.filter((a) => a.startsWith("src/")),
    ["src/features/b/b.test.ts"],
  );
  assert.deepEqual(readTestPasses(passesFile).suites.appTests, {
    "client/src/features/a/a.unit.test.ts": c1,
    "client/src/features/b/b.test.ts": c2,
  });

  // Commit 3 edits only A and fails -> A's old pass at c1 is DROPPED before running; B stays at c2.
  write(
    "client/src/features/a/logic.ts",
    'import { add } from "@app/common/math.js";\nexport const a = () => add(5, 5);\n',
  );
  const c3 = commit("break a");
  ran.length = 0;
  try {
    runCheck(c3, {
      outcomes: { "client/src/features/a/a.unit.test.ts": "failed" },
    });
  } catch {
    // expected
  }
  assert.deepEqual(readTestPasses(passesFile).suites.appTests, {
    "client/src/features/b/b.test.ts": c2,
  });

  // Non-ancestor pass commit (simulated amend/rebase) must NOT be skipped.
  const planNonAncestor = planIncrementalSuite({
    root,
    head: c3,
    mergeBase: main,
    fresh: false,
    cleanTree: true,
    savedPasses: {
      "client/src/features/b/b.test.ts": "f".repeat(40),
    },
    selectSince: (fromRef) =>
      selectAffectedAppTests({ root, fromRef, toRef: c3 }),
  });
  assert.ok(planNonAncestor.toRun.includes("client/src/features/b/b.test.ts"));
  assert.equal(planNonAncestor.skipped.length, 0);

  // Dirty working tree must NOT skip any test.
  const planDirty = planIncrementalSuite({
    root,
    head: c2,
    mergeBase: main,
    fresh: false,
    cleanTree: false,
    savedPasses: {
      "client/src/features/a/a.unit.test.ts": c1,
      "client/src/features/b/b.test.ts": c2,
    },
    selectSince: (fromRef) => selectAffectedAppTests({ root, fromRef }),
  });
  assert.equal(planDirty.skipped.length, 0);
  assert.equal(planDirty.toRun.length, 2);

  // Fresh run ignores saved passes and runs all branch-affected tests.
  ran.length = 0;
  runCheck(c3, {
    fresh: true,
    outcomes: {
      "client/src/features/a/a.unit.test.ts": "passed",
      "client/src/features/b/b.test.ts": "passed",
    },
  });
  const freshCall = ran.find((args) => args[1] === "test:app");
  assert.deepEqual(
    freshCall?.filter((a) => a.startsWith("src/")),
    ["src/features/a/a.unit.test.ts", "src/features/b/b.test.ts"],
  );
});

test("real repository app test graph discovers all Vitest tests and maps logic and data files accurately", () => {
  const entries = readGitEntries(repoRoot);
  const all = discoverAppTests(repoRoot);
  assert.ok(all.length >= 30, `Expected app tests, got ${all.length}`);
  const head = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
  const none = selectAffectedAppTests({
    root: repoRoot,
    fromRef: head,
    toRef: head,
  });
  assert.deepEqual(none, { full: false, tests: [] });

  const forFile = (file: string) =>
    selectAffectedAppTestsForChanges({
      root: repoRoot,
      entries,
      beforeEntries: entries,
      changed: [file],
    });
  const derivedSel = forFile("common/src/features/core/logic/derived.ts");
  assert.equal(derivedSel.full, false);
  assert.ok(
    derivedSel.tests.includes(
      "client/src/features/core/logic/derived.unit.test.ts",
    ),
  );
  const routeSel = forFile("lint/api-route-lists.json");
  assert.equal(routeSel.full, false);
  assert.deepEqual(routeSel.tests, [
    "client/src/features/core/tests/api-change-routes.test.ts",
  ]);
  const setupSel = forFile("client/src/features/core/tests/global-setup.ts");
  assert.equal(setupSel.full, false);
  assert.ok(
    setupSel.tests.includes(
      "client/src/features/core/tests/full-application.test.ts",
    ),
  );
  assert.ok(
    !setupSel.tests.includes(
      "client/src/features/core/logic/derived.unit.test.ts",
    ),
  );
});

test("incremental script tests via run-script-tests.ts --affected reuse untouched passes and drop failed passes", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "inc-scripts-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const runGit = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      env: gitEnv,
      encoding: "utf8",
    }).trim();
  const write = (rel: string, content: string) => {
    const full = path.join(root, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  };
  const commit = (message: string) => {
    runGit("add", "-A");
    runGit("commit", "-qm", message, "--no-gpg-sign");
    return runGit("rev-parse", "HEAD");
  };

  runGit("init", "-q", "-b", "main");
  write("package.json", '{"type":"module"}\n');
  for (const file of [
    "run-script-tests.ts",
    "incremental-tests.ts",
    "incremental-test-store.ts",
    "node-test-results-reporter.mjs",
    "check-app-test-inputs.ts",
    "ci-inputs.ts",
    "template-files.ts",
    "dev-slot.ts",
    "dev-slot-ripsaw.ts",
    "dev-slot-watch.ts",
    "dev-slot-load.ts",
  ]) {
    cpSync(
      path.join(repoRoot, "scripts", file),
      path.join(root, "scripts", file),
    );
  }
  write("scripts/alpha.ts", "export const alpha = 1;\n");
  write("scripts/beta.ts", "export const beta = 1;\n");
  write(
    "scripts/alpha.test.ts",
    'import assert from "node:assert/strict";\nimport test from "node:test";\nimport { alpha } from "./alpha.ts";\ntest("alpha", () => assert.equal(alpha, 1));\n',
  );
  write(
    "scripts/beta.test.ts",
    'import assert from "node:assert/strict";\nimport test from "node:test";\nimport { beta } from "./beta.ts";\ntest("beta", () => assert.equal(beta, 1));\n',
  );
  const main = commit("init");
  runGit("update-ref", "refs/remotes/origin/main", main);
  runGit("switch", "-qc", "feature/scripts");

  // Commit 1 edits both alpha and beta.
  write("scripts/alpha.ts", "export const alpha = 1; // c1\n");
  write("scripts/beta.ts", "export const beta = 1; // c1\n");
  const c1 = commit("edit alpha and beta");

  const runAffected = (extra: string[] = []) => {
    const childEnv: NodeJS.ProcessEnv = {
      ...gitEnv,
      DEV_SLOT_BYPASS: "1",
      DEV_LOCAL_WORKERS: "2",
    };
    delete childEnv.CI;
    delete childEnv.PR_READY_FRESH;
    return spawnSync(
      process.execPath,
      ["scripts/run-script-tests.ts", "--affected", ...extra],
      {
        cwd: root,
        encoding: "utf8",
        env: childEnv,
      },
    );
  };

  const first = runAffected();
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stdout, /scripts\/alpha\.test\.ts/);
  assert.match(first.stdout, /scripts\/beta\.test\.ts/);
  const passesFile = testPassesPath(root);
  assert.deepEqual(readTestPasses(passesFile).suites.scriptTests, {
    "scripts/alpha.test.ts": c1,
    "scripts/beta.test.ts": c1,
  });

  // Commit 2 edits only alpha -> beta.test.ts is skipped, only alpha.test.ts runs.
  write("scripts/alpha.ts", "export const alpha = 1; // c2\n");
  const c2 = commit("edit alpha only");
  const second = runAffected();
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /1 passed already/);
  assert.match(second.stdout, /scripts\/alpha\.test\.ts/);
  assert.doesNotMatch(second.stdout, /scripts\/beta\.test\.ts/);
  assert.deepEqual(readTestPasses(passesFile).suites.scriptTests, {
    "scripts/alpha.test.ts": c2,
    "scripts/beta.test.ts": c1,
  });

  // Running again at c2 skips both!
  const third = runAffected();
  assert.equal(third.status, 0, third.stdout + third.stderr);
  assert.match(third.stdout, /2 passed already.*none/);

  // Explicit --fresh runs both again.
  const fresh = runAffected(["--fresh"]);
  assert.equal(fresh.status, 0, fresh.stdout + fresh.stderr);
  assert.match(fresh.stdout, /scripts\/alpha\.test\.ts/);
  assert.match(fresh.stdout, /scripts\/beta\.test\.ts/);

  // Breaking alpha drops its old pass and fails; beta keeps its pass.
  write("scripts/alpha.ts", "export const alpha = 999;\n");
  commit("break alpha");
  const broken = runAffected();
  assert.equal(broken.status, 1, broken.stdout + broken.stderr);
  assert.equal(
    readTestPasses(passesFile).suites.scriptTests["scripts/alpha.test.ts"],
    undefined,
  );
  assert.equal(
    readTestPasses(passesFile).suites.scriptTests["scripts/beta.test.ts"],
    c2,
  );
});

test("corrupt or mismatched test pass records and unreliable reports never skip or record passes", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "inc-parse-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const passesFile = path.join(dir, "passes.json");

  writeFileSync(passesFile, "{not json");
  assert.deepEqual(readTestPasses(passesFile).suites.appTests, {});

  recordTestPasses(passesFile, "appTests", {
    passed: ["client/src/a.test.ts"],
    failed: [],
    head: "a".repeat(40),
    nodeVersion: "v99.0.0",
  });
  assert.deepEqual(
    readTestPasses(passesFile, { nodeVersion: "v24.0.0" }).suites.appTests,
    {},
  );

  dropTestPasses(passesFile, "appTests", ["client/src/a.test.ts"], {
    nodeVersion: "v99.0.0",
  });
  assert.deepEqual(
    readTestPasses(passesFile, { nodeVersion: "v99.0.0" }).suites.appTests,
    {},
  );

  // Non-zero exit with zero reported failed files (e.g. crash/unhandled error) is unreliable.
  const vitestFile = path.join(dir, "vitest.json");
  writeFileSync(
    vitestFile,
    JSON.stringify({
      success: true,
      testResults: [
        { name: path.join(dir, "client/src/a.test.ts"), status: "passed" },
      ],
    }),
  );
  assert.equal(
    parseVitestJsonReport(vitestFile, {
      root: dir,
      expectedFiles: ["client/src/a.test.ts"],
      exitCode: 1,
    }).reliable,
    false,
  );

  const nodeEvents = path.join(dir, "events.jsonl");
  writeFileSync(
    nodeEvents,
    JSON.stringify({
      type: "pass",
      file: path.join(dir, "scripts/a.test.ts"),
    }) + "\n",
  );
  assert.equal(
    parseNodeTestEvents(nodeEvents, {
      root: dir,
      expectedFiles: ["scripts/a.test.ts"],
      exitCode: 1,
    }).reliable,
    false,
  );

  // Script selector falls back to full when package.json changes.
  const fullScript = selectAffectedScriptTests({
    root: repoRoot,
    fromRef: "0".repeat(40),
    toRef: "HEAD",
    allTests: ["scripts/a.test.ts"],
    selectScripts: (base) =>
      selectScriptTests({ root: repoRoot, affected: true, base }),
  });
  assert.equal(fullScript.full, true);
});
