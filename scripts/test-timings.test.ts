import VitestTimings from "../client/build/vitest-timings.ts";
import assert from "node:assert/strict";
import {
  writeFileSync,
  mkdtempSync,
  rmSync,
  readdirSync,
  readFileSync,
} from "node:fs";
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
  const baseline = path.join(
    dir,
    readdirSync(dir).find(
      (name) =>
        name.startsWith("baseline-") &&
        JSON.parse(readFileSync(path.join(dir, name), "utf8"))[0].duration ===
          130,
    )!,
  );
  writeFileSync(baseline, "private baseline content");
  const warnings: string[] = [];
  t.mock.method(process.stderr, "write", (message: string) => {
    warnings.push(message);
    return true;
  });
  process.env.GITHUB_STEP_SUMMARY = root;
  run(2000, true);
  assert.equal(JSON.parse(readFileSync(baseline, "utf8"))[0].duration, 2000);
  observeTimings(() => {
    throw new Error("private failure");
  }, root);
  assert.equal(warnings.length, 3);
  assert.ok(
    warnings.every(
      (message) => !message.includes(root) && !message.includes("private"),
    ),
  );
  assert.equal(process.exitCode, exitCode);
});

test("the Vitest reporter keeps slow collection when a filter skips every test", async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "filtered-timings-"));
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
  const reporter = new VitestTimings();
  reporter.reportRoot = root;
  const file = {
    moduleId: path.resolve(
      import.meta.dirname,
      "../client/src/filtered.unit.test.ts",
    ),
    project: { name: "unit", vitest: { config: { maxWorkers: 2 } } },
    state: () => "skipped",
    children: {
      allTests: () => [
        { id: "filtered", result: () => ({ state: "skipped" }) },
      ],
    },
    diagnostic: () => ({ duration: 1234, collectDuration: 750 }),
  };
  await reporter.onTestRunEnd(
    [file] as unknown as Parameters<typeof reporter.onTestRunEnd>[0],
    [],
    "passed",
  );
  const output = readFileSync(summary, "utf8");
  assert.match(
    output,
    /filtered\.unit\.test\.ts — collection only, collection 750ms > 500ms/,
  );
  assert.doesNotMatch(output, /1234ms|unit > 1000ms/);
});
