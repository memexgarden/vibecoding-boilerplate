import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  decideAffectedPush,
  isPushGuardEnabled,
} from "./check-affected-push.ts";
import { PROJECT_INPUTS_FILE } from "./ci-inputs.ts";
import { setup as setupPrReady } from "./pr-ready-fixture.ts";

const ZERO = "0".repeat(40);
const OWN_REMOTE = "git@github.com:AcmeOrg/DemoApp.git";

/** A branch with two commits on top of main, configured with origin and Draft CI. */
function setUp(t: TestContext, { withDraftCi = true } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "check-affected-push-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
      { cwd: root, encoding: "utf8" },
    ).trim();
  const commit = (message: string) => {
    git("commit", "-qm", message, "--allow-empty", "--no-gpg-sign");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  git("remote", "add", "origin", OWN_REMOTE);
  if (withDraftCi) {
    mkdirSync(path.join(root, ".github/workflows"), { recursive: true });
    cpSync(
      new URL("../.github/workflows/ci.yml", import.meta.url),
      path.join(root, ".github/workflows/ci.yml"),
    );
    git("add", ".github");
  }
  const main = commit("main");
  git("update-ref", "refs/remotes/origin/main", main);
  git("switch", "-qc", "feature/a");
  const first = commit("first");
  const second = commit("second");
  const save = (record: unknown) =>
    writeFileSync(
      path.join(root, ".git/pr-ready.json"),
      typeof record === "string" ? record : JSON.stringify(record),
    );
  const savePass = (head: string, base: string) =>
    save({ head, checks: { check: { status: "passed", base } } });
  const push = (
    sha: string,
    {
      ref = "refs/heads/feature/a",
      remoteUrl = OWN_REMOTE,
      env = {} as Record<string, string>,
    } = {},
  ) =>
    decideAffectedPush({
      env,
      stdin: `refs/heads/feature/a ${sha} ${ref} ${ZERO}\n`,
      remoteUrl,
      cwd: root,
    });
  return { root, git, main, first, second, save, savePass, push };
}

test("refuses a commit until exactly this commit passed on a base on origin/main", (t) => {
  const { main, first, second, savePass, push } = setUp(t);

  const refused = push(second);
  assert.equal(refused.allow, false);
  assert.match(JSON.stringify(refused), new RegExp(second));
  assert.match(JSON.stringify(refused), /pnpm run pr:ready check/);

  savePass(first, main);
  assert.equal(push(second).allow, false);
  assert.deepEqual(push(first), { allow: true });

  // Case-insensitive match against own repository URL.
  assert.equal(
    push(second, { remoteUrl: "https://github.com/acmeorg/demoapp.git" }).allow,
    false,
  );

  savePass(second, main);
  assert.deepEqual(
    push(second, { remoteUrl: "https://github.com/acmeorg/demoapp" }),
    { allow: true },
  );
});

test("refuses a pass whose base is not on origin/main or has no base", (t) => {
  const { second, save, savePass, push } = setUp(t);
  savePass(second, second);
  assert.equal(push(second).allow, false);

  save({ head: second, checks: { check: { status: "passed" } } });
  assert.equal(push(second).allow, false);

  save({ head: second, checks: { check: null } });
  assert.equal(push(second).allow, false);
});

test("allows deletions, tags, commits on origin/main, PR_READY_PUSH=1, forks, and non-GitHub remotes", (t) => {
  const { main, second, push } = setUp(t);
  const allowed = { allow: true };
  assert.deepEqual(push(main), allowed);
  assert.deepEqual(push(ZERO), allowed);
  assert.deepEqual(push(second, { ref: "refs/tags/v1" }), allowed);
  assert.deepEqual(push(second, { env: { PR_READY_PUSH: "1" } }), allowed);
  for (const remoteUrl of [
    "git@github.com:contributor/DemoApp.git",
    "https://github.com/AcmeOrg/other-repo.git",
    "git@gitlab.com:AcmeOrg/DemoApp.git",
    "/tmp/app.git",
  ]) {
    assert.deepEqual(push(second, { remoteUrl }), allowed, remoteUrl);
  }
});

test("applies offline only when Draft CI workflow exists or project enables pushGuard", (t) => {
  const { root, second, push } = setUp(t, { withDraftCi: false });
  assert.equal(isPushGuardEnabled(root), false);
  assert.deepEqual(push(second), { allow: true });

  mkdirSync(path.join(root, "scripts"), { recursive: true });
  writeFileSync(
    path.join(root, PROJECT_INPUTS_FILE),
    JSON.stringify({ pushGuard: true }),
  );
  assert.equal(isPushGuardEnabled(root), true);
  assert.equal(push(second).allow, false);

  // Project can also explicitly disable the guard even when ci.yml has Draft CI.
  const withCi = setUp(t, { withDraftCi: true });
  assert.equal(isPushGuardEnabled(withCi.root), true);
  mkdirSync(path.join(withCi.root, "scripts"), { recursive: true });
  writeFileSync(
    path.join(withCi.root, PROJECT_INPUTS_FILE),
    JSON.stringify({ pushGuard: false }),
  );
  assert.equal(isPushGuardEnabled(withCi.root), false);
  assert.deepEqual(withCi.push(withCi.second), { allow: true });
});

test("warns without raw error text and allows when the lookup fails", (t) => {
  const { git, second, save, push } = setUp(t);
  const assertWarnsCleanly = (rawFragment: string) => {
    const decision = push(second);
    assert.equal(decision.allow, true);
    const warning = (decision as { warning?: string }).warning ?? "";
    assert.match(warning, /the push goes on/);
    assert.ok(!warning.includes(rawFragment), warning);
  };
  save("{not json");
  assertWarnsCleanly("SyntaxError");
  save("[]");
  assertWarnsCleanly("Invalid record");
  git("update-ref", "-d", "refs/remotes/origin/main");
  assertWarnsCleanly("fatal:");
});

test("a new pr:ready check run drops the old pass of the same commit before it starts", (t) => {
  const x = setupPrReady(t);
  mkdirSync(path.join(x.root, ".github/workflows"), { recursive: true });
  cpSync(
    new URL("../.github/workflows/ci.yml", import.meta.url),
    path.join(x.root, ".github/workflows/ci.yml"),
  );
  x.git(x.root, "add", ".github");
  x.git(x.root, "commit", "-m", "Add Draft CI");

  const sha = x.git(x.root, "rev-parse", "HEAD");
  const checkPush = () =>
    decideAffectedPush({
      env: {},
      stdin: `refs/heads/feature/trial ${sha} refs/heads/feature/trial ${ZERO}\n`,
      remoteUrl: "https://github.com/example/project.git",
      cwd: x.root,
    });

  assert.equal(checkPush().allow, false);
  assert.equal(x.run("check").status, 0);
  assert.deepEqual(checkPush(), { allow: true });

  // Starting a new run that fails drops the old pass for the same commit.
  assert.equal(x.run("check", { FAIL_CHECK: "1" }).status, 1);
  assert.equal(checkPush().allow, false);
});

test("the pre-push hook reads stdin once, runs both guards with literal paths, and stops at a refusal", (t) => {
  const { second } = setUp(t);
  const manifest = JSON.parse(readFileSync("package.json", "utf8")) as {
    "simple-git-hooks": Record<string, string>;
  };
  const hook = manifest["simple-git-hooks"]["pre-push"]!;
  assert.match(hook, /\bnode scripts\/check-ready-push\.ts\b/);
  assert.match(hook, /\bnode scripts\/check-affected-push\.ts\b/);

  const line = `refs/heads/feature/a ${second} refs/heads/feature/a ${ZERO}\n`;
  const run = (refusedBy: string) =>
    spawnSync(
      "sh",
      [
        "-c",
        `pnpm() { shift 1; echo "$2 $4 $(cat)"; [ "$2" != "${refusedBy}" ]; }\n${hook}`,
        "pre-push",
        "origin",
        OWN_REMOTE,
      ],
      { cwd: process.cwd(), input: line, encoding: "utf8" },
    );
  const passed = run("");
  assert.equal(passed.status, 0, passed.stderr);
  for (const script of ["check-ready-push.ts", "check-affected-push.ts"]) {
    assert.ok(
      passed.stdout.includes(`scripts/${script} ${OWN_REMOTE} ${line.trim()}`),
      passed.stdout,
    );
    assert.notEqual(run(`scripts/${script}`).status, 0, script);
  }
});
