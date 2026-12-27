import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  cachedChecks,
  resolveCheckConcurrency,
  runWithConcurrency,
  selectCheckScripts,
} from "./run-ci-checks.ts";

test("selectCheckScripts filters package scripts by regex in declaration order", () => {
  const scripts = {
    "check:format": "pnpm run format:check",
    "check:lint": "pnpm run lint",
    "check:scripts": "pnpm run test:scripts",
    "test:app": "vitest run",
  };
  assert.deepEqual(selectCheckScripts(scripts, "^check:"), [
    "check:format",
    "check:lint",
    "check:scripts",
  ]);
  assert.deepEqual(selectCheckScripts(scripts, "^check:(?!scripts$)"), [
    "check:format",
    "check:lint",
  ]);
});

test("resolveCheckConcurrency bounds local runs and keeps full parallelism on CI", () => {
  assert.equal(resolveCheckConcurrency({ CI: "true" }, 8), 8);
  assert.equal(resolveCheckConcurrency({ CI: "true" }, 2), 4);
  assert.equal(resolveCheckConcurrency({ DEV_LOCAL_WORKERS: "3" }, 12), 3);
});

test("runWithConcurrency enforces max active tasks and preserves result order", async () => {
  let active = 0;
  let peak = 0;
  const results = await runWithConcurrency([1, 2, 3, 4, 5], 2, async (n) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 25));
    active--;
    return n * 10;
  });
  assert.equal(peak, 2);
  assert.deepEqual(results, [10, 20, 30, 40, 50]);
});

test("only configured root checks use Turbo locally", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "checks-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual([...cachedChecks(root, {})], []);
  writeFileSync(
    path.join(root, "turbo.json"),
    JSON.stringify({
      tasks: {
        "//#check:types": {},
        "//#check:live": { cache: false },
        "check:package": {},
        "//#build": {},
      },
    }),
  );
  assert.deepEqual([...cachedChecks(root, {})], ["check:types"]);
  assert.deepEqual([...cachedChecks(root, { CI: "true" })], []);
});

test(
  "checks that stall stop on a computer without Ripsaw",
  { skip: process.platform === "win32" },
  (t) => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), "stalled-checks-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const {
      DEV_SLOT_PAUSE_FILE: _pauseFile,
      RIPSAW_ACTIVE: _active,
      ...inherited
    } = process.env;
    const module = new URL("./run-ci-checks.ts", import.meta.url).href;
    const result = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
          import { runProjectChecks } from ${JSON.stringify(module)};
          const stalls = () => new Promise((resolve) => setTimeout(resolve, 60_000, 0));
          await runProjectChecks(".", "^check:", 1, stalls);
        `,
      ],
      {
        cwd,
        env: {
          ...inherited,
          CI: "",
          DEV_SLOT_BYPASS: "",
          DEV_SLOT_STALL_MINUTES: "0.02",
          PATH: "/usr/bin:/bin",
          TMPDIR: cwd,
        },
        encoding: "utf8",
        timeout: 50_000,
      },
    );

    // Without the watcher, only the time limit of this test ends the job.
    assert.equal(result.error, undefined);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /stopped "run-ci-checks", because it stalled/);
  },
);
