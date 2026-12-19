// Run with pnpm run test:scripts. Which jobs the check step runs.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { setup } from "./pr-ready-fixture.ts";

test("check uses input hashes for selective skips across commits and optional project checks", (t) => {
  const x = setup(t);
  // Push the setup commit to origin/main so base hashes reflect the branch diff.
  x.git(x.root, "push", "origin", "HEAD:refs/heads/main");
  x.git(x.root, "fetch", "origin", "main");

  // A feature UI edit skips app tests, live-start, and script tests.
  x.commit(
    x.root,
    "client/src/features/demo/page.tsx",
    "export const x = 1;\n",
  );
  assert.equal(x.run("check").status, 0);
  assert.equal(
    readFileSync(x.calls, "utf8"),
    "run ci:checks:fast\nrun test:browser --forbid-only\n",
  );

  // An explicit rerun on the same passed HEAD still re-verifies browser tests.
  const failedBrowser = x.run("check", {
    FAIL_CMD: "run test:browser --forbid-only",
  });
  assert.equal(failedBrowser.status, 1);
  assert.equal(x.record().checks.check, null);

  // Server edit runs app, browser, and live-start; a follow-up UI commit
  // reuses the passed app and live-start hashes and reruns only browser.
  x.git(x.root, "reset", "--hard", "origin/main");
  writeFileSync(x.calls, "");
  x.commit(
    x.root,
    "server/src/features/demo/logic.ts",
    "export const s = 1;\n",
  );
  assert.equal(x.run("check").status, 0);
  assert.equal(
    readFileSync(x.calls, "utf8"),
    "run ci:checks:fast\nrun test:app\nrun test:browser --forbid-only\nrun test:live-start\n",
  );
  writeFileSync(x.calls, "");
  x.commit(
    x.root,
    "client/src/features/demo/page.tsx",
    "export const x = 2;\n",
  );
  assert.equal(x.run("check").status, 0);
  assert.equal(
    readFileSync(x.calls, "utf8"),
    "run ci:checks:fast\nrun test:browser --forbid-only\n",
  );

  x.git(x.root, "reset", "--hard", "origin/main");
  writeFileSync(x.calls, "");
  x.commit(x.root, "docs/agents/note.md", "# Note\n");
  assert.equal(x.run("check").status, 0);
  assert.equal(readFileSync(x.calls, "utf8"), "run ci:checks\n");

  writeFileSync(x.calls, "");
  x.commit(
    x.root,
    "package.json",
    JSON.stringify({ scripts: { "ci:local:project": "echo ok" } }) + "\n",
  );
  assert.equal(x.run("check").status, 0);
  assert.equal(
    readFileSync(x.calls, "utf8"),
    "run ci:checks\nrun test:app\nrun test:browser --forbid-only\nrun test:live-start\nrun ci:local:project\n",
  );
});

test("check after a merge of main runs again only the jobs that the branch's own changes reach", (t) => {
  const x = setup(t);
  x.git(x.root, "push", "origin", "HEAD:refs/heads/main");
  x.git(x.root, "fetch", "origin", "main");
  x.git(x.upstream, "pull", "--quiet", "origin", "main");
  const server = "server/src/features/demo/logic.ts";
  x.commit(x.root, server, "export const s = 1;\n");
  assert.equal(x.run("check").status, 0);
  const all =
    "run ci:checks:fast\nrun test:app\nrun test:browser --forbid-only\nrun test:live-start\n";
  assert.equal(readFileSync(x.calls, "utf8"), all);

  // Main changes another server file. After the merge only the fast checks
  // run, because the branch's own changes did not change since the pass.
  x.commit(
    x.upstream,
    "server/src/features/other/logic.ts",
    "export const o = 1;\n",
  );
  x.git(x.upstream, "push", "origin", "main");
  x.git(x.root, "fetch", "origin", "main");
  x.git(x.root, "merge", "--no-edit", "origin/main");
  writeFileSync(x.calls, "");
  const merged = x.run("check");
  assert.equal(merged.status, 0, merged.output);
  assert.equal(readFileSync(x.calls, "utf8"), "run ci:checks:fast\n");
  assert.match(
    merged.output,
    /Skipping pnpm run test:app \(since its last pass, only the merged base branch changed appTests inputs\)/,
  );

  // Main changes the branch's own file, and the branch resolves the
  // conflict. The resolution is a change of the branch, so its jobs run again.
  x.commit(x.upstream, server, "export const s = 2;\n");
  x.git(x.upstream, "push", "origin", "main");
  x.git(x.root, "fetch", "origin", "main");
  // The merge stops at the conflict. It needs the identity of the fixture,
  // because CI has no global one.
  assert.throws(() => x.git(x.root, "merge", "--no-edit", "origin/main"));
  writeFileSync(path.join(x.root, server), "export const s = 3;\n");
  x.git(x.root, "add", server);
  x.git(x.root, "commit", "--no-edit");
  writeFileSync(x.calls, "");
  assert.equal(x.run("check").status, 0);
  assert.equal(readFileSync(x.calls, "utf8"), all);
});

test("check without a merge runs a job again when the branch reverts its own file", (t) => {
  const x = setup(t);
  x.git(x.root, "push", "origin", "HEAD:refs/heads/main");
  x.git(x.root, "fetch", "origin", "main");
  const server = "server/src/features/demo/logic.ts";
  x.commit(x.root, server, "export const s = 1;\n");
  x.commit(x.root, "server/src/features/demo/more.ts", "export const m = 1;\n");
  assert.equal(x.run("check").status, 0);
  x.git(x.root, "rm", "--quiet", server);
  x.git(x.root, "commit", "-m", "Remove the logic");
  writeFileSync(x.calls, "");
  assert.equal(x.run("check").status, 0);
  assert.match(readFileSync(x.calls, "utf8"), /run test:app/);
});
