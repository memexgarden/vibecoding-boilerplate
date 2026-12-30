import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
  selectAffectedScriptTests,
  testPassesPath,
} from "./incremental-tests.ts";
import { env, git } from "./pr-repository-fixture.ts";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

/** The saved passes, whatever the environment of the run that saved them. */
const savedPasses = (file: string): Record<string, string> =>
  existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8")).suites.scriptTests.files
    : {};

/** A repository where the last commit `c1` edits what both tests import. */
function makeScriptRepo(t: TestContext) {
  const root = mkdtempSync(path.join(os.tmpdir(), "inc-scripts-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const runGit = (...args: string[]) => git(root, ...args);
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

  write("scripts/alpha.ts", "export const alpha = 1; // c1\n");
  write("scripts/beta.ts", "export const beta = 1; // c1\n");
  const c1 = commit("edit alpha and beta");

  const runAffected = (extra: string[] = [], more: NodeJS.ProcessEnv = {}) => {
    const childEnv: NodeJS.ProcessEnv = {
      ...env,
      DEV_SLOT_BYPASS: "1",
      DEV_LOCAL_WORKERS: "2",
      ...more,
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

  return { root, write, commit, main, c1, runAffected };
}

test("affected script tests reuse untouched passes and drop failed passes", (t) => {
  const { root, write, commit, c1, runAffected } = makeScriptRepo(t);
  const first = runAffected();
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stdout, /scripts\/alpha\.test\.ts/);
  assert.match(first.stdout, /scripts\/beta\.test\.ts/);
  const passesFile = testPassesPath(root);
  assert.deepEqual(savedPasses(passesFile), {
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
  assert.deepEqual(savedPasses(passesFile), {
    "scripts/alpha.test.ts": c2,
    "scripts/beta.test.ts": c1,
  });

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
  assert.equal(savedPasses(passesFile)["scripts/alpha.test.ts"], undefined);
  assert.equal(savedPasses(passesFile)["scripts/beta.test.ts"], c2);
});

test("a run that leaves out tests of a file neither saves nor uses a pass", (t) => {
  const { root, runAffected } = makeScriptRepo(t);
  const filter = "--test-name-pattern=no such test";
  const filtered = runAffected([filter]);
  assert.equal(filtered.status, 0, filtered.stdout + filtered.stderr);
  assert.deepEqual(savedPasses(testPassesPath(root)), {});

  const all = runAffected();
  assert.equal(all.status, 0, all.stdout + all.stderr);
  assert.doesNotMatch(all.stdout, /passed already/);
  assert.match(runAffected().stdout, /2 passed already/);
  assert.doesNotMatch(runAffected([filter]).stdout, /passed already/);
});

test("a pass counts only in the environment that it ran in", (t) => {
  const { runAffected } = makeScriptRepo(t);
  assert.equal(runAffected([], { NODE_ENV: "test" }).status, 0);
  assert.match(
    runAffected([], { NODE_ENV: "test" }).stdout,
    /2 passed already/,
  );
  assert.doesNotMatch(
    runAffected([], { NODE_ENV: "production" }).stdout,
    /passed already/,
  );
});

test("a run with another reporter drops the pass of a file that fails", (t) => {
  const { root, write, commit, runAffected } = makeScriptRepo(t);
  write(
    "scripts/alpha.ts",
    'export const alpha = process.env.TERM === "fail" ? 2 : 1;\n',
  );
  commit("read a variable that is not part of the environment key");
  assert.equal(runAffected().status, 0);
  const passesFile = testPassesPath(root);
  assert.equal(Object.keys(savedPasses(passesFile)).length, 2);
  const failed = runAffected(["--fresh", "--test-reporter=spec"], {
    TERM: "fail",
  });
  assert.equal(failed.status, 1, failed.stdout + failed.stderr);
  assert.equal(savedPasses(passesFile)["scripts/alpha.test.ts"], undefined);
});

test("a commit during the run saves no pass", (t) => {
  const { root, write, commit, runAffected } = makeScriptRepo(t);
  write(
    "scripts/alpha.test.ts",
    `import { execFileSync } from "node:child_process";
import test from "node:test";
import "./alpha.ts";
test("alpha", () => {
  execFileSync("git", ["commit", "--allow-empty", "-qm", "other", "--no-gpg-sign"]);
});
`,
  );
  commit("commit in a test");
  const run = runAffected();
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.deepEqual(savedPasses(testPassesPath(root)), {});
});

test("a file that was interrupted after its first test gets no pass", (t) => {
  const { root, write, commit, runAffected } = makeScriptRepo(t);
  write(
    "scripts/alpha.test.ts",
    `import test from "node:test";
import "./alpha.ts";
test("first", () => {});
test("second", () => process.exit(1));
`,
  );
  commit("stop in the second test");
  const run = runAffected();
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.deepEqual(Object.keys(savedPasses(testPassesPath(root))), [
    "scripts/beta.test.ts",
  ]);
});

test("a change of package.json selects all script tests", (t) => {
  const { root, write, commit, c1 } = makeScriptRepo(t);
  const allTests = ["scripts/alpha.test.ts", "scripts/beta.test.ts"];
  const since = (toRef: string) =>
    selectAffectedScriptTests({
      root,
      fromRef: c1,
      toRef,
      allTests,
      selectScripts: () => [],
    });
  write("scripts/alpha.ts", "export const alpha = 1; // c2\n");
  assert.equal(since(commit("edit alpha")).full, false);
  write("package.json", '{"type":"module","private":true}\n');
  assert.deepEqual(since(commit("edit package.json")), {
    full: true,
    reason: "package.json affects all script tests",
    tests: allTests,
  });
});
