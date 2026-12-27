import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { parseCpuTime, readProcesses } from "./dev-slot-load.ts";
import {
  joinQueue,
  readJobs,
  readTask,
  type JobRequest,
} from "./dev-slot-queue.ts";
import { readShipStart, recordShipStart, shipFile } from "./dev-slot-ship.ts";
import { measuredFile, pauseFile, type Measured } from "./dev-slot-watch.ts";

const MINUTE_MS = 60_000;
const TOTAL = os.totalmem();

function report(
  { jobFile }: { jobFile: string },
  {
    uses = 0,
    free = 0,
    memoryBytes = 1024,
  }: { uses?: number; free?: number; memoryBytes?: number } = {},
) {
  const load = { cores: uses, memoryBytes };
  const measured: Measured = {
    at: Date.now(),
    now: load,
    whole: load,
    free: { cores: free, memoryBytes: TOTAL * 0.9 },
  };
  writeFileSync(measuredFile(jobFile), JSON.stringify(measured));
}

function createQueue(t: TestContext) {
  const slotRoot = mkdtempSync(path.join(os.tmpdir(), "dev-slot-queue-"));
  t.after(() => rmSync(slotRoot, { recursive: true, force: true }));
  const join = (request: Partial<JobRequest> = {}) =>
    joinQueue({
      slotRoot,
      request: {
        name: "job",
        cwd: slotRoot,
        kind: "small",
        taskStartedAt: 1000,
        ...request,
      },
      maxJobs: 3,
    });
  const teach = (kind: string, cores: number) => {
    const job = join({ kind });
    assert.equal(job.tryStart(), true);
    report(job, { uses: cores });
    job.leave();
  };
  return { slotRoot, join, teach };
}

test("a job of a task that ships longer goes before the jobs of later tasks", (t) => {
  const queue = createQueue(t);
  const running = queue.join({ taskStartedAt: 3000 });
  assert.equal(running.tryStart(), true);
  const newTask = queue.join({ taskStartedAt: 3000 });
  const oldTask = queue.join({ taskStartedAt: 1000 });

  assert.equal(newTask.tryStart(), false);
  running.leave();
  assert.equal(newTask.tryStart(), false);
  assert.equal(oldTask.tryStart(), true);
});

test("jobs start together while their measured load fits", (t) => {
  const queue = createQueue(t);
  queue.teach("small", 0.5);
  queue.teach("large", 1);
  const first = queue.join();
  assert.equal(first.tryStart(), true);
  const small = queue.join();
  assert.equal(small.tryStart(), false, "nothing is measured yet");

  report(first, { uses: 0.5, free: 1.8 });
  assert.equal(small.tryStart(), true);
  const large = queue.join({ kind: "large", taskStartedAt: 1000 });
  assert.equal(large.tryStart(), false);
  // The large job is first in line, so no later small job keeps it waiting.
  const later = queue.join({ taskStartedAt: 2000 });
  assert.equal(later.tryStart(), false);
  report(first, { uses: 0.5, free: 2.8 });
  assert.equal(large.tryStart(), true);
});

test("a job keeps the part of its load that it does not use yet", (t) => {
  const queue = createQueue(t);
  queue.teach("small", 0.5);
  queue.teach("large", 1);
  const starting = queue.join({ kind: "large" });
  assert.equal(starting.tryStart(), true);
  const next = queue.join();

  report(starting, { uses: 0, free: 2 });
  assert.equal(next.tryStart(), false);
  report(starting, { uses: 1, free: 2 });
  assert.equal(next.tryStart(), true);
});

test("a job without a measured load stays unknown for the next time", (t) => {
  const queue = createQueue(t);
  const unmeasured = queue.join();
  assert.equal(unmeasured.tryStart(), true);
  report(unmeasured, { uses: 0, memoryBytes: 0 });
  unmeasured.leave();

  assert.equal(existsSync(path.join(queue.slotRoot, "loads")), false);
});

test("no more jobs run than the maximum", (t) => {
  const queue = createQueue(t);
  queue.teach("small", 0.1);
  const jobs = [queue.join(), queue.join(), queue.join(), queue.join()];
  const started = jobs.map((job) => {
    const isStarted = job.tryStart();
    report(job, { uses: 0.1, free: 100 });
    return isStarted;
  });

  assert.equal(started.filter(Boolean).length, 3);
});

test("a job that waits for another job takes no place", (t) => {
  const queue = createQueue(t);
  const paused = queue.join();
  assert.equal(paused.tryStart(), true);
  const next = queue.join();
  assert.equal(next.tryStart(), false);
  writeFileSync(pauseFile(paused.jobFile), "");

  assert.equal(next.tryStart(), true);
});

test("a suspended or dead job does not stop the jobs behind it", (t) => {
  const queue = createQueue(t);
  const suspended = queue.join();
  const minuteAgo = new Date(Date.now() - MINUTE_MS);
  utimesSync(suspended.jobFile, minuteAgo, minuteAgo);
  writeFileSync(
    path.join(queue.slotRoot, "jobs", "dead.json"),
    JSON.stringify({ id: "dead", pid: 999_999, startedAt: 1, requestedAt: 1 }),
  );
  const next = queue.join({ taskStartedAt: 2000 });

  assert.equal(next.tryStart(), true);
  assert.equal(readJobs(queue.slotRoot).length, 1);
  suspended.leave();
  next.leave();
  assert.deepEqual(readdirSync(path.join(queue.slotRoot, "jobs")), []);
});

function createProject(slotRoot: string, branch: string) {
  const project = path.join(slotRoot, "project");
  mkdirSync(project);
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: project, stdio: "pipe" });
  git("init", "--quiet");
  const checkout = (name: string) =>
    git("symbolic-ref", "HEAD", `refs/heads/${name}`);
  checkout(branch);
  return { project, checkout };
}

test("a branch keeps the time of its first ship, and other jobs count from now", (t) => {
  const { slotRoot } = createQueue(t);
  const { project, checkout } = createProject(slotRoot, "first");
  const isNew = () => Date.now() - readTask(project).since < MINUTE_MS;
  assert.equal(readTask(project).repository, "project");
  assert.ok(isNew());

  recordShipStart(project);
  const hourAgo = new Date(Date.now() - 60 * MINUTE_MS);
  utimesSync(shipFile(project)!, hourAgo, hourAgo);
  const shippedAt = readTask(project).since;
  assert.ok(!isNew());
  recordShipStart(project);

  assert.equal(readTask(project).since, shippedAt);
  for (const name of ["constructor", `feature/${"\u6e2c".repeat(30)}`]) {
    checkout(name);
    assert.equal(readShipStart(project), null);
    recordShipStart(project);
    assert.ok(readShipStart(project));
  }
  checkout("first");
  assert.equal(readTask(project).since, shippedAt);
});

test(
  "ship commands that start together keep the time of the first one",
  { timeout: 30_000 },
  async (t) => {
    const { slotRoot } = createQueue(t);
    const { project } = createProject(slotRoot, "first");
    const module = new URL("./dev-slot-ship.ts", import.meta.url).href;
    const ships = Array.from({ length: 4 }, () =>
      once(
        spawn(process.execPath, [
          "--input-type=module",
          "-e",
          `import { recordShipStart } from "${module}"; recordShipStart(${JSON.stringify(project)});`,
        ]),
        "close",
      ),
    );
    let first = readShipStart(project);
    while (first === null) {
      await delay(5);
      first = readShipStart(project);
    }

    assert.deepEqual(
      (await Promise.all(ships)).map(([status]) => status),
      [0, 0, 0, 0],
    );
    assert.equal(readShipStart(project), first);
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
    const readUsed = () => {
      const { user, system } = process.cpuUsage();
      return (user + system) / 1_000_000;
    };
    // Whole seconds would be wrong by about half a second here.
    while (Math.abs((readUsed() % 1) - 0.5) > 0.05);
    const used = readUsed();
    const measured = readProcesses().get(process.pid)?.cpuSeconds ?? 0;

    assert.ok(Math.abs(measured - used) < 0.1, `${measured} of ${used} s`);
  },
);
