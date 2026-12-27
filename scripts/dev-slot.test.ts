import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  defaultSlotRoot,
  isSlotBypassed,
  resolveLocalWorkers,
  withDevSlot,
} from "./dev-slot.ts";
import { readJobs } from "./dev-slot-queue.ts";
import { isAlive } from "./dev-slot-watch.ts";

const GIB = 1024 ** 3;
// Windows has no `ps`.
const hasProcessTable = process.platform !== "win32";
const devSlotModule = new URL("./dev-slot.ts", import.meta.url).href;
const devSlotScript = fileURLToPath(devSlotModule);

test("defaultSlotRoot uses /tmp/dev-slots on POSIX and honors DEV_SLOT_ROOT", () => {
  assert.equal(defaultSlotRoot({}, "darwin"), "/tmp/dev-slots");
  assert.equal(defaultSlotRoot({}, "linux"), "/tmp/dev-slots");
  assert.equal(
    defaultSlotRoot({ DEV_SLOT_ROOT: "/var/tmp/custom-slots" }, "darwin"),
    path.resolve("/var/tmp/custom-slots"),
  );
  assert.equal(
    defaultSlotRoot({}, "win32"),
    path.join(os.tmpdir(), "dev-slots"),
  );
});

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

/** A queue of its own, so the jobs of this computer do not decide the result. */
function createQueue(t: TestContext) {
  const slotRoot = mkdtempSync(path.join(os.tmpdir(), "dev-slot-test-"));
  t.after(() => rmSync(slotRoot, { recursive: true, force: true }));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CI: "",
    DEV_SLOT_BYPASS: "",
    DEV_SLOT_HELD: "",
    DEV_SLOT_ROOT: slotRoot,
  };
  async function run(script: string, options: string[] = []) {
    const child = spawn(
      process.execPath,
      [
        devSlotScript,
        "run",
        ...options,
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
  return { slotRoot, env, run };
}

test("a second job waits for the first and an abort takes it out of the line", async (t) => {
  const { slotRoot, env } = createQueue(t);
  const oneJob = { ...env, DEV_SLOT_MAX: "1" };
  const order: string[] = [];
  const gate = Promise.withResolvers<void>();
  const first = withDevSlot(
    async () => {
      await gate.promise;
      order.push("first");
    },
    { env: oneJob },
  );
  const controller = new AbortController();
  const aborted = withDevSlot(() => order.push("aborted"), {
    env: oneJob,
    signal: controller.signal,
  });
  const second = withDevSlot(() => order.push("second"), { env: oneJob });
  await delay(600);
  assert.equal(readJobs(slotRoot).length, 3);
  controller.abort(new Error("stopped by the person"));
  await assert.rejects(aborted, /stopped by the person|AbortError|aborted/);
  gate.resolve();
  await Promise.all([first, second]);

  assert.deepEqual(order, ["first", "second"]);
  assert.equal(readJobs(slotRoot).length, 0);
});

test(
  "a job inside a job runs at once, also without its environment",
  { skip: !hasProcessTable },
  async (t) => {
    const { slotRoot, run } = createQueue(t);
    const { code, output } = await run(`
    import { withDevSlot } from ${JSON.stringify(devSlotModule)};
    process.env.DEV_SLOT_MAX = "1";
    await withDevSlot(() => console.log("first inner job"));
    delete process.env.DEV_SLOT_HELD;
    await withDevSlot(() => console.log("second inner job"));
  `);

    assert.equal(code, 0, output);
    assert.match(output, /first inner job\nsecond inner job/);
    assert.equal(readJobs(slotRoot).length, 0);
  },
);

test("a job over its time limit stops with all that it started", async (t) => {
  const { slotRoot, run } = createQueue(t);
  // `spawnSync` blocks the job, as the lint and script test runners do.
  const { code, output } = await run(
    `
      import { spawnSync } from "node:child_process";
      spawnSync(process.execPath, ["-e", \`
        require("node:fs").writeFileSync(process.env.DEV_SLOT_ROOT + "/pid", String(process.pid));
        setTimeout(() => {}, 60_000);
      \`]);
    `,
    ["--max-minutes", "0.02"],
  );

  assert.notEqual(code, 0, output);
  assert.match(output, /stopped .* its time limit/);
  const started = Number(readFileSync(path.join(slotRoot, "pid"), "utf8"));
  assert.ok(started > 0);
  assert.equal(isAlive(started), false);
  assert.equal(readJobs(slotRoot).length, 0);
});

test("the time limit also stops a process that ignores the first signal", async (t) => {
  const { slotRoot, run } = createQueue(t);
  // The command ends with code 0, and the run must still count as failed.
  const { code, output } = await run(
    `
      import { spawn } from "node:child_process";
      process.on("SIGTERM", () => process.exit(0));
      const child = spawn(process.execPath, ["-e", \`
        process.on("SIGTERM", () => {});
        require("node:fs").writeFileSync(process.env.DEV_SLOT_ROOT + "/pid", String(process.pid));
        setTimeout(() => {}, 60_000);
      \`], { stdio: "ignore" });
      await new Promise((resolve) => child.once("close", resolve));
    `,
    ["--max-minutes", "0.02"],
  );
  assert.equal(code, 1, output);
  assert.match(output, /its time limit/);
  const stubborn = Number(readFileSync(path.join(slotRoot, "pid"), "utf8"));
  const deadline = Date.now() + 15_000;
  while (isAlive(stubborn) && Date.now() < deadline) {
    await delay(100);
  }

  assert.equal(isAlive(stubborn), false);
});

test(
  "a job that stalls stops before its time limit",
  { skip: !hasProcessTable },
  async (t) => {
    const { env, run } = createQueue(t);
    env.DEV_SLOT_STALL_MINUTES = "0.02";
    const { code, output } = await run("setTimeout(() => {}, 60_000);");

    assert.notEqual(code, 0, output);
    assert.match(output, /stopped .* it stalled/);
    assert.doesNotMatch(output, /its time limit/);
  },
);

const activities = {
  "uses the processor": `
    for (const end = Date.now() + 8000; Date.now() < end; ) {
      const before = process.cpuUsage();
      while (process.cpuUsage(before).user < 200_000);
      await delay(500);
    }
  `,
  "starts processes": `
    for (const end = Date.now() + 8000; Date.now() < end; ) {
      spawnSync("sleep", ["0.5"]);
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
          const { env, run } = createQueue(activityTest);
          env.DEV_SLOT_STALL_MINUTES = "0.02";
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

test("no file or message of the queue holds the arguments of a job", async (t) => {
  const { run } = createQueue(t);
  const { output } = await run(
    `
      import { readdirSync, readFileSync } from "node:fs";
      const jobs = process.env.DEV_SLOT_ROOT + "/jobs/";
      for (const file of readdirSync(jobs)) {
        console.log(readFileSync(jobs + file, "utf8"));
      }
      setTimeout(() => {}, 60_000, "password-in-an-argument");
    `,
    ["--max-minutes", "0.02"],
  );

  assert.match(output, /"startedAt":\d+/);
  assert.match(output, /its time limit/);
  assert.doesNotMatch(output, /password-in-an-argument/);
});

test("the time limit does not run while a job waits for another job", async (t) => {
  const { run } = createQueue(t);
  const { code, output } = await run(
    `
      import { rmSync, writeFileSync } from "node:fs";
      writeFileSync(process.env.DEV_SLOT_PAUSE_FILE, "");
      await new Promise((resolve) => setTimeout(resolve, 3000));
      rmSync(process.env.DEV_SLOT_PAUSE_FILE);
    `,
    ["--max-minutes", "0.02"],
  );

  assert.equal(code, 0, output);
});

test(
  "the load of a job is measured for the next one of its kind",
  { skip: !hasProcessTable },
  async (t) => {
    const { slotRoot, run } = createQueue(t);
    const { code, output } = await run(`
    const end = Date.now() + 2500;
    while (Date.now() < end);
  `);

    assert.equal(code, 0, output);
    const [file] = readdirSync(path.join(slotRoot, "loads"));
    assert.ok(file);
    const load = JSON.parse(
      readFileSync(path.join(slotRoot, "loads", file), "utf8"),
    ) as { cores: number; memoryBytes: number };
    assert.ok(load.cores > 0.05 && load.cores < 3, `cores ${load.cores}`);
    assert.ok(load.memoryBytes > 20 * 1024 ** 2);
  },
);
