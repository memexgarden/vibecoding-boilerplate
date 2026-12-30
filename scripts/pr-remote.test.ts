import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { pullTextHash } from "./agent-review-local-pass.ts";
import {
  TITLE,
  assertOnlyCheckedHead,
  git,
  setup,
  pullRequest,
  withPull,
} from "./pr-ship-fixture.ts";

function draft(root: string) {
  const head = git(root, "rev-parse", "HEAD");
  return {
    ...withPull,
    PULLS: JSON.stringify([
      {
        ...JSON.parse(pullRequest(true, head))[0],
        labels: [{ name: "remote-babysit" }],
      },
    ]),
    RUNS: JSON.stringify({
      workflow_runs: [
        {
          id: 11,
          display_title: "Draft CI",
          head_sha: head,
          run_number: 1,
          pull_requests: [{ number: 7 }],
        },
      ],
    }),
    JOBS: JSON.stringify({
      jobs: [{ name: "CI passed", status: "completed", conclusion: "success" }],
    }),
  };
}

function addProjectCheck(root: string) {
  writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ scripts: { "ci:local:project": "benchmark" } }),
  );
  git(root, "add", "package.json");
  git(root, "commit", "-m", "Add benchmark");
}

// The answers to the first reads of the pull request. Later reads get PULLS.
function firstPulls(root: string, ...pulls: string[]) {
  const dir = path.join(root, ".git");
  for (const [index, pull] of pulls.entries()) {
    writeFileSync(path.join(dir, String(index + 1)), pull);
  }
  return { PULLS_SEQ: dir };
}

const meeting = (t: TestContext) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pr-remote-meet-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { MEET: dir };
};

test("the review and local checks run in parallel before draft CI starts, and both are reused after the wait", (t) => {
  const x = setup(t);
  addProjectCheck(x.root);
  const input = draft(x.root);
  const old = pullRequest(true, "old");
  const result = x.run("ship-all --remote", {
    ...input,
    ...meeting(t),
    ...firstPulls(x.root, old, old),
    BENCHMARK_FLAG: "slower",
    JOBS: input.JOBS.replace("completed", "in_progress"),
  });
  assert.equal(result.status, 2, result.output);
  assert.match(result.output, /\[render-benchmark\] REVIEW slower/);
  const calls = x.calls();
  const labelAt = calls.indexOf("labels[]=remote-babysit");
  assert.ok(labelAt > 0, calls);
  assert.ok(calls.indexOf("run review:local") < labelAt, calls);
  assert.ok(calls.indexOf("run ci:checks") < labelAt, calls);
  assert.ok(calls.indexOf("run ci:local:project") < labelAt, calls);
  assert.equal(
    git(x.origin, "rev-parse", "feature/trial"),
    git(x.root, "rev-parse", "HEAD"),
  );
  assert.doesNotMatch(calls, /agent-review-local-pass|gh pr ready/);
  assert.equal(x.record().checks.check.status, "passed");
  assert.equal(x.record().checks.project.status, "passed");
  const done = x.run("ship-all --remote", input);
  assert.equal(done.status, 0, done.output);
  assert.equal(x.calls().match(/^run review:local$/gm)?.length, 1);
  assert.equal(x.calls().match(/^run ci:checks/gm)?.length, 1);
  assert.equal(x.calls().match(/^run ci:local:project$/gm)?.length, 1);
  assert.match(x.calls(), /agent-review-local-pass[\s\S]*gh pr ready 7/);

  git(x.root, "commit", "--allow-empty", "-m", "New head");
  assert.equal(x.run("ship-all --remote", draft(x.root)).status, 0);
  assert.equal(x.calls().match(/^run ci:local:project$/gm)?.length, 2);
  assert.equal(x.calls().match(/^run review:local$/gm)?.length, 2);
});

test("open findings stop the command before draft CI, while saving the passed local checks for retry", (t) => {
  for (const [step, isDraft] of [
    ["ship-all", true],
    ["push-all", false],
  ] as const) {
    const x = setup(t);
    addProjectCheck(x.root);
    const result = x.run(`${step} --remote`, {
      ...withPull,
      ...meeting(t),
      PULLS: pullRequest(isDraft, "old"),
      REVIEW_STATUS: "1",
    });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /open findings/);
    assert.equal(x.record().checks.review, null);
    assert.equal(x.record().checks.check.status, "passed");
    assert.doesNotMatch(
      x.calls(),
      /--undo|remote-babysit|ci.yml\/runs|agent-review-local-pass/,
    );
    assert.equal(git(x.origin, "branch", "--list", "feature/trial"), "");
  }
});

test("a failed local check in remote mode lets review finish and save, pushes nothing, and reuses review on retry", (t) => {
  const x = setup(t);
  const input = draft(x.root);
  const failed = x.run("ship-all --remote", {
    ...input,
    ...meeting(t),
    PULLS: pullRequest(true, "old"),
    FAIL_CHECK: "1",
  });
  assert.equal(failed.status, 1, failed.output);
  assert.match(failed.output, /local CI checks failed/);
  assert.equal(x.record().checks.review.status, "passed");
  assert.equal(x.record().checks.check, null);
  assert.doesNotMatch(
    x.calls(),
    /remote-babysit|ci.yml\/runs|agent-review-local-pass|gh pr ready/,
  );
  assert.equal(git(x.origin, "branch", "--list", "feature/trial"), "");

  const retried = x.run("ship-all --remote", input);
  assert.equal(retried.status, 0, retried.output);
  assert.equal(x.calls().match(/^run review:local$/gm)?.length, 1);
  assert.equal(x.calls().match(/^run ci:checks$/gm)?.length, 2);
  assert.match(x.calls(), /agent-review-local-pass[\s\S]*gh pr ready 7/);
});

test("a replacement pull request never receives the original request's push or label", (t) => {
  const x = setup(t);
  const old = pullRequest(true, "old");
  const next = JSON.stringify([{ ...JSON.parse(old)[0], number: 8 }]);
  const result = x.run("ship-all --remote", {
    ...withPull,
    ...firstPulls(x.root, old),
    PULLS: next,
  });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /pull request changed during review/);
  assert.doesNotMatch(
    x.calls(),
    /--undo|labels\[\]=remote-babysit|ci.yml\/runs/,
  );
  assert.equal(git(x.origin, "branch", "--list", "feature/trial"), "");
});

test("a failed project check stops before the draft CI lookup and keeps the review pass", (t) => {
  const x = setup(t);
  addProjectCheck(x.root);
  const input = draft(x.root);
  const result = x.run("ship-all --remote", {
    ...input,
    PULLS: pullRequest(true, "old"),
    FAIL_RUN: "run ci:local:project",
  });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /Failure in run ci:local:project/);
  assert.doesNotMatch(
    x.calls(),
    /remote-babysit|ci.yml\/runs|agent-review-local-pass|gh pr ready/,
  );
  const done = x.run("ship-all --remote", input);
  assert.equal(done.status, 0, done.output);
  assert.equal(x.calls().match(/^run review:local$/gm)?.length, 1);
  assert.equal(x.calls().match(/^run ci:local:project$/gm)?.length, 2);
});

test("a description edited while draft CI runs gets a new review before sign-off", (t) => {
  const x = setup(t);
  const input = draft(x.root);
  const pending = input.JOBS.replace("completed", "in_progress");
  assert.equal(
    x.run("ship-all --remote", { ...input, JOBS: pending }).status,
    2,
  );
  const done = x.run("ship-all --remote", {
    ...input,
    PULLS: input.PULLS.replace("The reason.", "Edited"),
    LOCAL_TEXT: JSON.stringify(pullTextHash({ title: TITLE, body: "Edited" })),
  });
  assert.equal(done.status, 0, done.output);
  assert.equal(x.calls().match(/^run review:local$/gm)?.length, 2);
  assert.match(x.calls(), /agent-review-local-pass[\s\S]*gh pr ready 7/);
});

test("a commit or edit during project checks cannot sign off or pass a new state", (t) => {
  for (const change of ["COMMIT_DURING", "EDIT_DURING"]) {
    const x = setup(t);
    addProjectCheck(x.root);
    const input = draft(x.root);
    const result = x.run("ship-all --remote", {
      ...input,
      [change]: "run ci:local:project",
    });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /HEAD or the working tree changed/);
    assert.doesNotMatch(x.calls(), /agent-review-local-pass|gh pr ready/);
    if (existsSync(path.join(x.root, ".git/pr-ready.json"))) {
      assert.ok(!x.record().checks.project);
      assert.equal(x.record().head, JSON.parse(input.PULLS)[0].head.sha);
    }
  }
});

test("remote readiness requires a current successful aggregate", (t) => {
  const x = setup(t);
  const input = draft(x.root);
  for (const patch of [
    { RUNS: input.RUNS.replace(git(x.root, "rev-parse", "HEAD"), "stale") },
    { JOBS: input.JOBS.replace("completed", "in_progress") },
    { RUNS: input.RUNS.replace("Draft CI", "Other") },
  ]) {
    assert.equal(x.run("ship-all --remote", { ...input, ...patch }).status, 2);
  }
  for (const state of ["failure", "cancelled", "skipped"]) {
    const JOBS = input.JOBS.replace("success", state);
    assert.equal(x.run("ship-all --remote", { ...input, JOBS }).status, 1);
  }
  assert.equal(x.calls().match(/^run review:local$/gm)?.length, 1);
  assert.doesNotMatch(x.calls(), /agent-review-local-pass|gh pr ready/);
});
test("remote publication reviews locally and requires sign-off before readiness", (t) => {
  const x = setup(t);
  const input = draft(x.root);
  assert.equal(
    x.run("ship-all --remote", { ...input, REVIEW_STATUS: "1" }).status,
    1,
  );
  assert.equal(
    x.run("ship-all --remote", { ...input, FAIL_POST: "1" }).status,
    1,
  );
  assert.doesNotMatch(x.calls(), /gh pr ready/);
  const result = x.run("ship-all --remote", input);
  assert.equal(result.status, 0, result.output);
  assert.match(
    x.calls(),
    /run review:local[\s\S]*jobs\?[\s\S]*agent-review-local-pass[\s\S]*gh pr ready 7/,
  );
  assert.equal(x.calls().match(/^run ci:checks$/gm)?.length, 1);
});

test("remote publication never signs off a commit made during its GitHub calls", (t) => {
  // The second read of the jobs comes after the last check of HEAD.
  for (const during of [
    { COMMIT_GH: "/jobs?", COMMIT_GH_CALL: "2" },
    { COMMIT_GH: "/comments " },
  ]) {
    const x = setup(t);
    const checked = git(x.root, "rev-parse", "HEAD");
    git(x.root, "push", "origin", "HEAD:refs/heads/feature/trial");
    const result = x.run("ship-all --remote", { ...draft(x.root), ...during });
    assertOnlyCheckedHead({
      x,
      result,
      checked,
      refused: during.COMMIT_GH === "/jobs?",
      published: checked,
    });
    assert.equal(
      /gh pr ready 7/.test(x.calls()),
      during.COMMIT_GH === "/comments ",
    );
  }
});

test("only a public repository with active draft CI selects hosted checks", (t) => {
  const x = setup(t);
  const mode = (extra: NodeJS.ProcessEnv) => {
    const result = x.run("mode", extra);
    assert.equal(result.status, 0, result.output);
    return result.output.trim();
  };
  assert.equal(mode({ VISIBILITY: "PUBLIC" }), "local");
  x.addDraftCI();
  assert.equal(mode({ VISIBILITY: "PUBLIC" }), "remote");
  for (const extra of [
    { VISIBILITY: "PRIVATE" },
    { VISIBILITY: "INTERNAL" },
    { VISIBILITY: "" },
    { VISIBILITY: "OTHER" },
    { VISIBILITY: "PUBLIC", FAIL_VISIBILITY: "1" },
    { VISIBILITY: "PUBLIC", CI_STATE: "disabled_manually" },
    { VISIBILITY: "PUBLIC", CI_STATE: "" },
  ]) {
    assert.equal(mode(extra), "local", JSON.stringify(extra));
  }
  // A comment about the label does not make drafts run the workflow.
  const file = path.join(x.root, ".github/workflows/ci.yml");
  const workflow = readFileSync(file, "utf8");
  for (const name of ["CI", "CI # 'remote-babysit' selects 'Draft CI'"]) {
    writeFileSync(
      file,
      workflow.replace(/^run-name:.*$/m, `run-name: ${name}`),
    );
    assert.equal(mode({ VISIBILITY: "PUBLIC" }), "local", name);
  }
  git(x.root, "remote", "set-url", "origin", "git@example.test:acme/app.git");
  git(x.root, "checkout", "--", ".github");
  assert.equal(mode({ VISIBILITY: "PUBLIC" }), "local");
});

test("the first publication uses the selected checks", (t) => {
  const x = setup(t);
  x.addDraftCI();
  const PULLS = pullRequest(true, "old");
  const hosted = x.run("ship-all", {
    ...withPull,
    PULLS,
    VISIBILITY: "PUBLIC",
  });
  assert.equal(hosted.status, 2, hosted.output);
  assert.match(hosted.output, /Use --local/);
  assert.match(x.calls(), /labels\[\]=remote-babysit/);
  assert.match(x.calls(), /run review:local/);
  assert.match(x.calls(), /run ci:checks/);
  assert.doesNotMatch(x.calls(), /gh pr ready/);
  const again = x.run("ship-all", {
    PULLS: pullRequest(false, "old"),
    VISIBILITY: "PUBLIC",
  });
  assert.equal(again.status, 1);
  assert.match(again.output, /requires a draft.*Use --local/);
  const done = x.run("ship-all", { ...draft(x.root), VISIBILITY: "PUBLIC" });
  assert.equal(done.status, 0, done.output);
  assert.match(x.calls(), /agent-review-local-pass[\s\S]*gh pr ready 7/);
  assert.equal(x.calls().match(/^run ci:checks$/gm)?.length, 1);
});

test("an update of a ready pull request uses the selected checks", (t) => {
  const x = setup(t);
  x.addDraftCI();
  const ready = {
    ...withPull,
    PULLS: pullRequest(false, "old"),
  };
  const local = x.run("push-all", { ...ready, VISIBILITY: "PRIVATE" });
  assert.equal(local.status, 0, local.output);
  assert.match(x.calls(), /run ci:checks/);
  assert.doesNotMatch(x.calls(), /--undo|remote-babysit/);
  // The command reads the pull request before, for and after the review pass.
  const hosted = x.run("push-all", {
    VISIBILITY: "PUBLIC",
    PULLS: pullRequest(true, "old"),
    ...firstPulls(x.root, ready.PULLS, ready.PULLS, ready.PULLS),
  });
  assert.equal(hosted.status, 2, hosted.output);
  assert.match(x.calls(), /gh pr ready 7 --undo[\s\S]*remote-babysit/);
});

test("an explicit choice wins and local publication adds no label", (t) => {
  const x = setup(t);
  x.addDraftCI();
  const local = x.run("ship-all --local", {
    ...withPull,
    VISIBILITY: "PUBLIC",
  });
  assert.equal(local.status, 0, local.output);
  assert.match(x.calls(), /run ci:checks/);
  assert.doesNotMatch(x.calls(), /remote-babysit|repo view/);
  const remote = x.run("ship-all --remote", {
    PULLS: pullRequest(true, "old"),
    VISIBILITY: "PRIVATE",
  });
  assert.equal(remote.status, 2, remote.output);
  assert.match(x.calls(), /labels\[\]=remote-babysit/);
  assert.doesNotMatch(x.calls(), /repo view/);
  for (const step of [
    "ship-all --other",
    "ship-all --local --remote",
    "mode --remote",
    "check --local",
  ]) {
    assert.match(x.run(step).output, /Use one of --local or --remote/);
  }
});

test("a changed description blocks remote publication", (t) => {
  const x = setup(t);
  const input = draft(x.root);
  const result = x.run("ship-all --remote", {
    ...input,
    PULLS: input.PULLS.replace("The reason.", "Edited"),
  });
  assert.equal(result.status, 1);
  assert.doesNotMatch(x.calls(), /agent-review-local-pass|gh pr ready/);
});
test("remote publication stops only when main moves to a conflict during local work", (t) => {
  for (const [file, during] of [
    ["main.txt", "run review:local"],
    ["file.txt", "run review:local"],
    ["file.txt", "run ci:local:project"],
  ] as const) {
    const x = setup(t);
    addProjectCheck(x.root);
    writeFileSync(path.join(x.root, "file.txt"), "branch\n");
    git(x.root, "commit", "-am", "Change the file");
    const result = x.run("ship-all --remote", {
      ...draft(x.root),
      MOVE_FILE: file,
      MOVE_DURING: during,
    });
    if (file === "main.txt") {
      assert.equal(result.status, 0, result.output);
      assert.match(x.calls(), /gh pr ready 7/);
    } else {
      assert.equal(result.status, 1);
      assert.match(result.output, /conflicts with origin\/main:\nfile\.txt/);
      assert.doesNotMatch(x.calls(), /--method POST|gh pr ready/);
      assert.equal(x.calls().includes("ci.yml/runs"), false);
    }
  }
});

test("a ready update requires confirmed draft status before pushing", (t) => {
  const x = setup(t);
  const result = x.run("push-all --remote", {
    PULLS: pullRequest(false, "old"),
  });
  assert.equal(result.status, 1);
  assert.match(x.calls(), /gh pr ready 7 --undo/);
  assert.equal(git(x.origin, "branch", "--list", "feature/trial"), "");
  assert.doesNotMatch(x.calls(), /remote-babysit|agent-review-local-pass/);
});

test("a ready fix returns to draft and completes in one call when draft CI passes during the project check", (t) => {
  const x = setup(t);
  const old = git(x.root, "rev-parse", "HEAD");
  addProjectCheck(x.root);
  const input = draft(x.root);
  const ready = pullRequest(false, old);
  const returned = input.PULLS.replace(git(x.root, "rev-parse", "HEAD"), old);
  const result = x.run("push-all --remote", {
    ...input,
    ...firstPulls(x.root, ready, ready, returned),
  });
  assert.equal(result.status, 0, result.output);
  assert.match(
    x.calls(),
    /run review:local[\s\S]*gh pr ready 7 --undo[\s\S]*agent-review-local-pass[\s\S]*gh pr ready 7/,
  );
  assert.equal(x.calls().match(/^run ci:local:project$/gm)?.length, 1);
  assert.equal(
    git(x.origin, "rev-parse", "feature/trial"),
    git(x.root, "rev-parse", "HEAD"),
  );
});

test("an explicitly skipped render benchmark is not cached as a project pass", (t) => {
  const x = setup(t);
  addProjectCheck(x.root);
  const input = draft(x.root);
  const first = x.run("ship-all --remote", {
    ...input,
    JOBS: input.JOBS.replace("completed", "in_progress"),
    RENDER_BENCHMARK: "skip",
  });
  assert.equal(first.status, 2, first.output);
  assert.equal(x.record().checks.project, undefined);
  assert.equal(x.calls().match(/^run ci:local:project$/gm)?.length, 1);
  assert.equal(x.calls().match(/^run review:local$/gm)?.length, 1);
  const second = x.run("ship-all --remote", input);
  assert.equal(second.status, 0, second.output);
  assert.equal(x.calls().match(/^run ci:local:project$/gm)?.length, 2);
  assert.equal(x.calls().match(/^run review:local$/gm)?.length, 1);
});

test("a project check that a reused pass lacks runs before anything reaches GitHub", (t) => {
  const x = setup(t);
  addProjectCheck(x.root);
  const input = { ...draft(x.root), PULLS: pullRequest(true, "old") };
  const reviewed = x.run("ship-all --remote", {
    ...input,
    REVIEW_STATUS: "1",
    RENDER_BENCHMARK: "skip",
  });
  assert.equal(reviewed.status, 1, reviewed.output);
  assert.equal(x.record().checks.check.status, "passed");
  assert.equal(x.record().checks.project, undefined);

  const retried = x.run("ship-all --remote", {
    ...input,
    FAIL_RUN: "run ci:local:project",
  });
  assert.equal(retried.status, 1, retried.output);
  assert.match(retried.output, /Failure in run ci:local:project/);
  assert.doesNotMatch(x.calls(), /remote-babysit|ci.yml\/runs|gh pr ready/);
  assert.equal(git(x.origin, "branch", "--list", "feature/trial"), "");
});
