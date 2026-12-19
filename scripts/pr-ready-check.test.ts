// Run with pnpm run test:scripts. Which jobs the check step runs.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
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
