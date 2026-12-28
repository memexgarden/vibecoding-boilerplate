import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { isSlotBypassed, resolveLocalWorkers } from "./dev-slot.ts";
import { parseCpuTime, readProcesses } from "./dev-slot-load.ts";
import { isAlive } from "./dev-slot-watch.ts";

const GIB = 1024 ** 3;
// Windows has no `ps`.
const hasProcessTable = process.platform !== "win32";
const devSlotModule = new URL("./dev-slot.ts", import.meta.url).href;
const devSlotScript = fileURLToPath(devSlotModule);

test("resolveLocalWorkers caps local runs, bypasses CI, and rejects invalid values", () => {
  assert.equal(resolveLocalWorkers({ CI: "true" }), undefined);
  assert.equal(resolveLocalWorkers({ DEV_SLOT_BYPASS: "1" }), undefined);
  assert.equal(isSlotBypassed({ CI: "true" }), true);
  assert.equal(isSlotBypassed({}), false);

  assert.equal(
    resolveLocalWorkers({}, { totalMemBytes: 32 * GIB, parallelism: 12 }),
    2,
  );
  assert.equal(
    resolveLocalWorkers({}, { totalMemBytes: 64 * GIB, parallelism: 12 }),
    4,
  );
  assert.equal(
    resolveLocalWorkers({}, { totalMemBytes: 128 * GIB, parallelism: 16 }),
    6,
  );
  assert.equal(resolveLocalWorkers({ DEV_LOCAL_WORKERS: "3" }), 3);
  assert.throws(
    () => resolveLocalWorkers({ DEV_LOCAL_WORKERS: "nope" }),
    /DEV_LOCAL_WORKERS must be a positive integer/,
  );
});

/** Runs a job that stalls after about a second, without the live Ripsaw. */
function createRunner(t: TestContext) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dev-slot-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const {
    DEV_SLOT_PAUSE_FILE: _pauseFile,
    RIPSAW_ACTIVE: _active,
    ...inherited
  } = process.env;
  const env: NodeJS.ProcessEnv = {
    ...inherited,
    CI: "",
    DEV_SLOT_BYPASS: "",
    DEV_SLOT_STALL_MINUTES: "0.02",
    PATH: "/usr/bin:/bin",
    TMPDIR: dir,
  };
  async function run(script: string) {
    const child = spawn(
      process.execPath,
      [
        devSlotScript,
        "run",
        "--",
        process.execPath,
        "--input-type=module",
        "-e",
        script,
      ],
      { env, stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const code = await new Promise<number | null>((resolve) => {
      child.once("close", resolve);
    });
    return { code, output };
  }
  return { dir, run };
}

test(
  "a job that stalls stops with all that it started",
  { skip: !hasProcessTable },
  async (t) => {
    const { dir, run } = createRunner(t);
    // `spawnSync` blocks the job, as the lint and script test runners do.
    const { code, output } = await run(`
      import { spawnSync } from "node:child_process";
      spawnSync(process.execPath, ["-e", \`
        require("node:fs").writeFileSync(process.env.TMPDIR + "/pid", String(process.pid));
        setTimeout(() => {}, 60_000);
      \`, "password-in-an-argument"]);
    `);

    assert.notEqual(code, 0, output);
    assert.match(output, /stopped .* it stalled/);
    assert.doesNotMatch(output, /password-in-an-argument/);
    const started = Number(readFileSync(path.join(dir, "pid"), "utf8"));
    assert.ok(started > 0);
    assert.equal(isAlive(started), false);
  },
);

test(
  "a stalled job fails and stops also when it ignores the first signal",
  { skip: !hasProcessTable },
  async (t) => {
    const { dir, run } = createRunner(t);
    // The command ends with code 0, and the run must still count as failed.
    const { code, output } = await run(`
      import { spawn } from "node:child_process";
      process.on("SIGTERM", () => process.exit(0));
      const child = spawn(process.execPath, ["-e", \`
        process.on("SIGTERM", () => {});
        require("node:fs").writeFileSync(process.env.TMPDIR + "/pid", String(process.pid));
        setTimeout(() => {}, 60_000);
      \`], { stdio: "ignore" });
      await new Promise((resolve) => child.once("close", resolve));
    `);
    assert.equal(code, 1, output);
    const stubborn = Number(readFileSync(path.join(dir, "pid"), "utf8"));
    const deadline = Date.now() + 15_000;
    while (isAlive(stubborn) && Date.now() < deadline) {
      await delay(100);
    }
    assert.equal(isAlive(stubborn), false);
  },
);

test("a job gives back its exit code and leaves no files", async (t) => {
  const { dir, run } = createRunner(t);
  const { code, output } = await run("process.exit(7)");
  assert.equal(code, 7, output);
  assert.deepEqual(readdirSync(dir), []);
});

const activities = {
  "uses the processor": `
    for (const end = Date.now() + 8000; Date.now() < end; ) {
      const before = process.cpuUsage();
      while (process.cpuUsage(before).user < 200_000);
      await delay(500);
    }
  `,
  "starts processes": `
    // Not a part of the second between two looks of the watcher. In step with it,
    // each look could fall between two processes.
    for (const end = Date.now() + 8000; Date.now() < end; ) {
      spawnSync("sleep", ["0.7"]);
    }
  `,
  "waits for another job": `
    writeFileSync(process.env.DEV_SLOT_PAUSE_FILE, "");
    await delay(8000);
  `,
};

test(
  "a job that still does something does not stall",
  { skip: !hasProcessTable, concurrency: true },
  async (t) => {
    await Promise.all(
      Object.entries(activities).map(([activity, script]) =>
        t.test(`it ${activity}`, async (activityTest) => {
          const { run } = createRunner(activityTest);
          const { code, output } = await run(`
            import { spawnSync } from "node:child_process";
            import { writeFileSync } from "node:fs";
            import { setTimeout as delay } from "node:timers/promises";
            ${script}
          `);

          assert.equal(code, 0, output);
        }),
      ),
    );
  },
);

test("the processor time of ps is read on each system", () => {
  assert.equal(parseCpuTime("18:42.50"), 1122.5);
  assert.equal(parseCpuTime("01:00:05"), 3605);
  assert.equal(parseCpuTime("2-01:00:00"), 176_400);
});

test(
  "the processor time of a process has parts of a second on each system",
  { skip: process.platform === "win32" },
  () => {
    // Whole seconds would be wrong by about half a second here.
    let used = 0;
    while (Math.abs((used % 1) - 0.5) > 0.05) {
      const { user, system } = process.cpuUsage();
      used = (user + system) / 1_000_000;
    }
    const measured = readProcesses().get(process.pid)?.cpuSeconds ?? 0;

    assert.ok(Math.abs(measured - used) < 0.1, `${measured} of ${used} s`);
  },
);
