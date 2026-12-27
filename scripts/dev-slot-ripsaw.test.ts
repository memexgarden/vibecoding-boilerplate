import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { ripsawPath } from "./dev-slot-ripsaw.ts";

const cli = fileURLToPath(new URL("./dev-slot.ts", import.meta.url));

test(
  "an installed Ripsaw runs a nested command once without logging arguments",
  {
    skip: process.platform === "win32",
  },
  (t) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "schedule-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const log = path.join(dir, "calls");
    writeFileSync(
      path.join(dir, "ripsaw"),
      `#!/bin/sh
echo "$@" >> "$TRACE"
test "$1" = run && test "$2" = -j && test "$4" = -- || exit 99
shift 4
export RIPSAW_ACTIVE=1
exec "$@"
`,
      { mode: 0o755 },
    );
    const env = {
      PATH: dir + path.delimiter + "/usr/bin:/bin",
      TRACE: log,
      npm_lifecycle_event: "check:types",
    };
    assert.equal(ripsawPath({ ...env, CI: "true" }), undefined);
    assert.equal(ripsawPath({ ...env, DEV_SLOT_BYPASS: "1" }), undefined);
    assert.equal(ripsawPath({ ...env, DEV_SLOT_ROOT: dir }), undefined);
    assert.equal(ripsawPath({ ...env, DEV_SLOT_MAX: "2" }), undefined);
    assert.equal(ripsawPath({ PATH: "" }), undefined);
    const binary = path.join(dir, "ripsaw");
    assert.equal(
      ripsawPath({ PATH: [binary, dir].join(path.delimiter) }),
      binary,
    );
    // The test runner may itself hold a slot. Submit this fixture directly
    // so the test cannot depend on the machine's live queue.
    const script = path.join(dir, "run.mjs");
    const scheduler = new URL("./dev-slot-ripsaw.ts", import.meta.url);
    writeFileSync(
      script,
      `
      import { submitScript, ripsawPath } from ${JSON.stringify(scheduler.href)};
      if (!process.env.RIPSAW_ACTIVE) {
        submitScript(ripsawPath(process.env), "fixture", "check:types");
      }
      process.execve(process.execPath, [process.execPath, ...process.argv.slice(2)], process.env);
    `,
    );
    const result = spawnSync(
      process.execPath,
      [
        script,
        cli,
        "run",
        "--",
        process.execPath,
        cli,
        "run",
        "--",
        process.execPath,
        "-e",
        "console.log(process.argv[1], process.env.DEV_SLOT_ARGV, process.env.RIPSAW_ACTIVE); process.exit(17)",
        "private value",
      ],
      { cwd: dir, env, encoding: "utf8", timeout: 15000 },
    );
    assert.equal(result.status, 17, result.stderr);
    assert.equal(result.stdout.trim(), "private value undefined 1");
    const calls = readFileSync(log, "utf8").trim();
    assert.match(calls, /^run -j [^ ]+:check-types -- /);
    assert.doesNotMatch(calls, /private value|\n/);
  },
);
