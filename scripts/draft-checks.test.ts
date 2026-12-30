import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { changedSources } from "./draft-checks.ts";
import { git } from "./pr-ship-fixture.ts";

const workflow = (name: string) =>
  readFileSync(
    new URL(`../.github/workflows/${name}.yml`, import.meta.url),
    "utf8",
  );

test("a draft gets the quick checks or the full CI, never both", () => {
  const quick = workflow("draft-checks");
  const label =
    "contains(github.event.pull_request.labels.*.name, 'remote-babysit')";
  assert.ok(
    quick.includes(
      `\n    if: \${{ github.event.action != 'labeled' && github.event.pull_request.draft && !${label} }}\n`,
    ),
  );
  assert.ok(
    workflow("ci").includes(
      `(!github.event.pull_request.draft || ${label}) }}`,
    ),
  );
  assert.match(
    quick,
    /check:effect[\s\S]*check:migrations[\s\S]*scripts\/draft-checks\.ts[\s\S]*check:format[\s\S]*check:types\|check:script-types\|test:scripts:affected/,
  );
});

test("switching to full CI cancels draft checks and unrelated labels leave them alone", () => {
  const quick = workflow("draft-checks");
  assert.match(quick, /types:[^\]]*labeled[^\]]*ready_for_review/);
  assert.ok(
    quick.includes(
      "github.event.action == 'labeled' && github.event.label.name != 'remote-babysit' && github.run_id || github.event.pull_request.number",
    ),
  );
  assert.match(quick, /cancel-in-progress: true/);
  // A later merge must not stop the run of an earlier commit of `main`.
  assert.ok(
    workflow("ci").includes(
      "\n  cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}\n",
    ),
  );
});

test("the quick checks cannot count as full CI and have no write access", () => {
  const quick = workflow("draft-checks");
  assert.doesNotMatch(
    quick,
    /name: (?:Draft CI|CI passed|Checks)$|ci:checks|cache\/save|secrets\.|\w+: write|pull_request_target/m,
  );
});

test("the lint covers each source that the pull request changes, and no other file", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "draft-checks-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const commit = (message: string, files: string[]) => {
    for (const file of files) {
      const target = path.join(root, file);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, `${message}\n`);
    }
    git(root, "add", ".");
    git(root, "commit", "-m", message);
  };
  git(root, "init", "--initial-branch=main");
  commit("Start", ["client/old.ts", "client/removed.ts", "server/same.ts"]);
  git(root, "switch", "-c", "feature/trial");
  commit("First push", ["scripts/first.mjs", "docs/note.md", "root.ts"]);
  git(root, "mv", "client/old.ts", "client/new name.tsx");
  git(root, "rm", "client/removed.ts");
  commit("Second push", ["lint/readme.md"]);
  git(root, "switch", "main");
  commit("Move main", ["server/from-main.ts"]);
  git(root, "merge", "--no-edit", "feature/trial");
  assert.deepEqual(changedSources(root), [
    "client/new name.tsx",
    "scripts/first.mjs",
  ]);
});
