import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { flags, observeTimings } from "../client/build/test-timings.ts";

test("flag only measurements above each budget", () => {
  for (const [group, limit] of [
    ["unit", 1000],
    ["application", 15000],
    ["browser", 30000],
  ] as const) {
    const row = {
      file: "example.test.ts",
      group,
      duration: limit,
      collect: 500,
    };
    assert.deepEqual(flags(row), []);
    assert.equal(
      flags({ ...row, duration: limit + 1, collect: 501 }, limit / 2).length,
      3,
    );
    assert.deepEqual(flags({ ...row, duration: 120 }, 100), []);
    assert.equal(flags({ ...row, duration: 121 }, 100).length, 1);
  }
});

test("compare successful runs with the same selection and preserve the exit code on report errors", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "test-timings-"));
  const previous = process.env.GITHUB_STEP_SUMMARY;
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
    if (previous === undefined) {
      delete process.env.GITHUB_STEP_SUMMARY;
    } else {
      process.env.GITHUB_STEP_SUMMARY = previous;
    }
  });
  const summary = path.join(root, "summary");
  process.env.GITHUB_STEP_SUMMARY = summary;
  const run = (
    duration: number,
    passed: boolean,
    workers = 2,
    filter = "a,b",
  ) =>
    observeTimings(
      () => ({
        rows: [{ file: "example.test.ts", group: "unit", duration }],
        workers,
        filter,
        passed,
      }),
      root,
    );
  const exitCode = process.exitCode;
  run(100, true);
  run(110, false);
  run(20, true, 2, "a");
  run(130, true);
  run(300, true, 1);
  assert.match(readFileSync(summary, "utf8"), /100ms → 130ms/);
  const dir = path.join(root, ".cache/test-timings");
  assert.equal(
    readdirSync(dir).filter((name) => name.startsWith("baseline-")).length,
    3,
  );
  process.env.GITHUB_STEP_SUMMARY = root;
  run(2000, true);
  assert.equal(process.exitCode, exitCode);
});
