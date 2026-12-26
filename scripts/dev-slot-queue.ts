// The one queue of all dev-slot jobs of this computer.
//
// Each job has a file in `jobs`. The job of the oldest task goes first, so a
// task that comes back with its next job does not start again at the end. The
// first job in line starts when its expected load is free, or when no other job
// runs. A later job starts only when the load of each job before it is free
// too, because small jobs would keep a large one waiting.
// `loads` keeps the load that each kind of job had, for the next time.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import type { Load } from "./dev-slot-load.ts";
import {
  isAlive,
  measuredFile,
  pauseFile,
  stopFile,
  type Measured,
} from "./dev-slot-watch.ts";

const GIB = 1024 ** 3;
const REFRESH_MS = 5000;
// A suspended job keeps its place and must not stop the jobs behind it.
const STALE_WAIT_MS = 30_000;
const STALE_MEASURE_MS = 10_000;
// After this time, the measured processor use says more than the expected one.
const STARTING_MS = 60_000;
// The load of a job that never ran here.
const UNKNOWN_LOAD: Load = { cores: 2, memoryBytes: 3 * GIB };
// With too few cores, jobs only run slower. With too little memory, the whole
// computer does.
const SPARE_CORES = 1;
const SPARE_MEMORY = 0.15;

export interface JobRequest {
  name: string;
  cwd: string;
  /** Jobs of one kind have about the same load. It never goes into a file. */
  kind: string;
  /** Unix time in ms. `readTask` takes it from the age of the worktree. */
  taskStartedAt: number;
}

export interface Job extends Omit<JobRequest, "kind"> {
  id: string;
  pid: number;
  requestedAt: number;
  startedAt: number | null;
  expected: Load;
}

export interface KnownJob extends Job {
  measured: Measured | null;
  /** The job itself waits for another job, so it uses nothing for now. */
  isPaused: boolean;
}

function readJson<Data>(file: string): Data | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Data;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
}

function writeJson(file: string, data: unknown): void {
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(data));
  renameSync(temporary, file);
}

const loadFile = (slotRoot: string, kind: string) =>
  path.join(
    slotRoot,
    "loads",
    `${createHash("sha256").update(kind).digest("hex").slice(0, 16)}.json`,
  );

/**
 * Identifies the task and the repository of a folder. A task has its own
 * worktree, so the task is as old as the worktree. The main checkout is not one
 * task, so each of its jobs counts from now.
 */
export function readTask(cwd: string): { repository: string; since: number } {
  let folders: string[];
  try {
    folders = execFileSync(
      "git",
      ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"],
      { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    )
      .trim()
      .split("\n");
  } catch {
    return { repository: cwd, since: Date.now() };
  }
  const [gitDir = "", commonDir = ""] = folders;
  return {
    repository: path.basename(path.dirname(commonDir)),
    // Git writes this file once, when it makes the worktree.
    since:
      gitDir === commonDir
        ? Date.now()
        : statSync(path.join(gitDir, "commondir")).mtimeMs,
  };
}

const goesBefore = (left: Job, right: Job) =>
  left.taskStartedAt - right.taskStartedAt ||
  left.requestedAt - right.requestedAt ||
  (left.id < right.id ? -1 : 1);

/** The live jobs, the running ones first and then in the order of the line. */
export function readJobs(slotRoot: string): KnownJob[] {
  const folder = path.join(slotRoot, "jobs");
  const jobs: KnownJob[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(folder).filter((name) => name.endsWith(".json"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }
  for (const name of names) {
    const file = path.join(folder, name);
    const job = readJson<Job>(file);
    if (!job) {
      continue;
    }
    if (!isAlive(job.pid)) {
      removeJob(file);
      continue;
    }
    const age =
      Date.now() - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0);
    if (job.startedAt !== null || age < STALE_WAIT_MS) {
      jobs.push({
        ...job,
        measured: readJson<Measured>(measuredFile(file)),
        isPaused: existsSync(pauseFile(file)),
      });
    }
  }
  return jobs.toSorted(
    (left, right) =>
      Number(left.startedAt === null) - Number(right.startedAt === null) ||
      goesBefore(left, right),
  );
}

function removeJob(file: string): void {
  for (const part of [
    file,
    measuredFile(file),
    pauseFile(file),
    stopFile(file),
  ]) {
    rmSync(part, { force: true });
  }
}

/** True when the load of the job is free now and stays free for the others. */
function fits(job: Job, started: KnownJob[], maxJobs: number): boolean {
  const running = started.filter(({ isPaused }) => !isPaused);
  if (running.length === 0) {
    return true;
  }
  const newest = running
    .flatMap(({ measured }) => (measured?.free ? [measured] : []))
    .toSorted((left, right) => right.at - left.at)[0];
  if (
    running.length >= maxJobs ||
    !newest?.free ||
    Date.now() - newest.at > STALE_MEASURE_MS
  ) {
    return false;
  }
  const free = { ...newest.free };
  // Each job keeps the part of its expected load that it does not use yet.
  for (const { startedAt, expected, measured } of running) {
    if (Date.now() - (startedAt ?? Date.now()) < STARTING_MS) {
      free.cores -= Math.max(0, expected.cores - (measured?.now.cores ?? 0));
    }
    free.memoryBytes -= Math.max(
      0,
      expected.memoryBytes - (measured?.now.memoryBytes ?? 0),
    );
  }
  return (
    free.cores - job.expected.cores >= SPARE_CORES &&
    free.memoryBytes - job.expected.memoryBytes >= SPARE_MEMORY * os.totalmem()
  );
}

/** True when it is the turn of a waiting job and its load is free. */
export function mayStart(
  id: string,
  jobs: KnownJob[],
  maxJobs: number,
): boolean {
  const running = jobs.filter(({ startedAt }) => startedAt !== null);
  for (const job of jobs.filter(({ startedAt }) => startedAt === null)) {
    if (!fits(job, running, maxJobs)) {
      return false;
    }
    if (job.id === id) {
      return true;
    }
    running.push(job);
  }
  return false;
}

function readExpected(slotRoot: string, kind: string): Load {
  const known = readJson<Load>(loadFile(slotRoot, kind)) ?? UNKNOWN_LOAD;
  return {
    // A job that can use every core also runs with fewer, only slower.
    cores: Math.min(os.cpus().length / 2, known.cores),
    memoryBytes: known.memoryBytes,
  };
}

function learn(slotRoot: string, kind: string, measured: Load): void {
  const file = loadFile(slotRoot, kind);
  const known = readJson<Load>(file) ?? measured;
  mkdirSync(path.dirname(file), { recursive: true });
  writeJson(file, {
    cores: (known.cores + measured.cores) / 2,
    // Too little memory hurts more than an unused slot, so it falls slowly.
    memoryBytes: Math.max(
      measured.memoryBytes,
      0.8 * known.memoryBytes + 0.2 * measured.memoryBytes,
    ),
  });
}

let jobsOfProcess = 0;

/** Puts a job in line. Call `tryStart` until it is true, and `leave` always. */
export function joinQueue({
  slotRoot,
  request: { kind, ...request },
  maxJobs,
}: {
  slotRoot: string;
  request: JobRequest;
  maxJobs: number;
}): { jobFile: string; tryStart: () => boolean; leave: () => void } {
  const requestedAt = Date.now();
  const folder = path.join(slotRoot, "jobs");
  mkdirSync(folder, { recursive: true });
  jobsOfProcess++;
  const id = `${requestedAt}-${process.pid}-${String(jobsOfProcess).padStart(6, "0")}`;
  const jobFile = path.join(folder, `${id}.json`);
  const job: Job = {
    ...request,
    id,
    pid: process.pid,
    requestedAt,
    startedAt: null,
    expected: readExpected(slotRoot, kind),
  };
  writeJson(jobFile, job);
  let refreshedAt = requestedAt;
  return {
    jobFile,
    tryStart() {
      if (Date.now() - refreshedAt > REFRESH_MS) {
        refreshedAt = Date.now();
        const now = new Date();
        utimesSync(jobFile, now, now);
      }
      if (!mayStart(id, readJobs(slotRoot), maxJobs)) {
        return false;
      }
      // Two jobs can start in the same moment and be one more than the maximum.
      // That costs less than a lock that a stopped job can leave behind.
      writeJson(jobFile, { ...job, startedAt: Date.now() });
      return true;
    },
    leave() {
      const measured = readJson<Measured>(measuredFile(jobFile));
      // Windows has no measurement of single jobs.
      if (measured && measured.whole.memoryBytes > 0) {
        learn(slotRoot, kind, measured.whole);
      }
      removeJob(jobFile);
    },
  };
}
