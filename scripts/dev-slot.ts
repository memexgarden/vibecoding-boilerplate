// Coordinates heavy local builds, checks, tests, and browser or simulator runs
// across worktrees and repositories on the same machine.
//
// Ripsaw admits local commands when installed. Other machines share
// the file queue. Both paths use the same watchdog and worker limits.
// CI runs bypass the gate and keep full runner parallelism.
//
// Usage:
//   node scripts/dev-slot.ts run [options] [--] <command> [...args]
//     --max-minutes N   stop the job after this time (default 60)
//     --nice N          the priority (default 10)
//   node scripts/dev-slot.ts status
//
// `heavy` and `bench`, the names of the former two queues, mean `run`, and
// their option `--limit` has no effect.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { ancestorPids, type Load } from "./dev-slot-load.ts";
import {
  joinQueue,
  readJobs,
  readTask,
  type JobRequest,
  type KnownJob,
} from "./dev-slot-queue.ts";
import { ripsawPath, submitScript } from "./dev-slot-ripsaw.ts";
import { pauseFile, startWatch, stopFile } from "./dev-slot-watch.ts";

const GIB = 1024 ** 3;
const POLL_MS = 250;
const MINUTE_MS = 60_000;
const DEFAULT_NICE = 10;
const DEFAULT_MAX_JOBS = 5;
// A mobile run also builds both apps, which took 32 minutes in total under load.
const DEFAULT_MAX_MINUTES = 60;
// Test runs and app builds that worked were quiet for less than one minute.
const DEFAULT_STALL_MINUTES = 5;
const COMMANDS = ["run", "heavy", "bench"];

export interface HardwareProfile {
  totalMemBytes?: number;
  parallelism?: number;
}

export interface SlotOptions {
  /** Names the job for people. Leave out arguments, they can hold secrets. */
  name?: string;
  /** Jobs with the same kind have about the same load. */
  kind?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  maxMinutes?: number;
}

function parsePositiveNumber(
  raw: string | undefined,
  name: string,
): number | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return undefined;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive number, got "${trimmed}".`);
  }
  return parsed;
}

function parsePositiveInteger(
  raw: string | undefined,
  name: string,
): number | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return undefined;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || String(parsed) !== trimmed) {
    throw new Error(`${name} must be a positive integer, got "${trimmed}".`);
  }
  return parsed;
}

export function isSlotBypassed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.CI === "true" || env.DEV_SLOT_BYPASS === "1";
}

export function defaultSlotRoot(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  const configured = env.DEV_SLOT_ROOT?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  // Use `/tmp/dev-slots` on POSIX because macOS gives GUI apps and login
  // shells different `$TMPDIR` paths under `/var/folders`.
  return platform === "win32"
    ? path.join(os.tmpdir(), "dev-slots")
    : "/tmp/dev-slots";
}

/**
 * Default worker cap for local test, lint, and check runners.
 * Returns `undefined` on CI or when bypassed so runners keep full parallelism.
 */
export function resolveLocalWorkers(
  env: NodeJS.ProcessEnv = process.env,
  hardware: HardwareProfile = {},
): number | undefined {
  if (isSlotBypassed(env)) {
    return undefined;
  }
  const override = parsePositiveInteger(
    env.DEV_LOCAL_WORKERS,
    "DEV_LOCAL_WORKERS",
  );
  if (override !== undefined) {
    return override;
  }
  const parallelism = Math.max(
    1,
    hardware.parallelism ?? os.availableParallelism(),
  );
  const memGiB = (hardware.totalMemBytes ?? os.totalmem()) / GIB;
  if (memGiB <= 36) {
    return Math.max(1, Math.min(2, Math.floor(parallelism / 4) || 1));
  }
  if (memGiB <= 72) {
    return Math.max(1, Math.min(4, Math.floor(parallelism / 2) || 1));
  }
  return Math.max(1, Math.min(6, Math.floor(parallelism / 2) || 1));
}

const minutesSince = (time: number) =>
  Math.round((Date.now() - time) / MINUTE_MS);

/** A job inside another job is part of the load of that job. */
function isInsideJob(slotRoot: string, env: NodeJS.ProcessEnv): boolean {
  if (env.DEV_SLOT_HELD === slotRoot) {
    return true;
  }
  // The variable is absent when a script cleans the environment of a child.
  const running = readJobs(slotRoot).filter((job) => job.startedAt !== null);
  if (running.length === 0) {
    return false;
  }
  const ancestors = ancestorPids();
  return running.some(({ pid }) => ancestors.has(pid));
}

/** Call from CLI entry points before any side effects. A callback already
 * in progress cannot be transferred to another process. */
export function scheduleScript(task: string): void {
  if (process.env.RIPSAW_ACTIVE === "1") {
    return;
  }
  const binary = ripsawPath(process.env);
  if (!binary || isInsideJob(defaultSlotRoot(), process.env)) {
    return;
  }
  const { repository } = readTask(process.cwd());
  submitScript(binary, repository, task);
}

async function waitForStart(
  tryStart: () => boolean,
  slotRoot: string,
  signal: AbortSignal | undefined,
): Promise<void> {
  const requestedAt = Date.now();
  let notified = false;
  while (true) {
    signal?.throwIfAborted();
    if (tryStart()) {
      return;
    }
    if (!notified && Date.now() - requestedAt >= 1000) {
      const running = readJobs(slotRoot)
        .flatMap((job) =>
          job.startedAt === null
            ? []
            : `pid ${job.pid} for ${minutesSince(job.startedAt)} min (${job.name})`,
        )
        .join(", ");
      process.stderr.write(
        `[dev-slot] waiting for free processor and memory. Running: ${running || "nothing"}\n`,
      );
      notified = true;
    }
    await delay(POLL_MS, undefined, signal ? { signal } : undefined);
  }
}

/** Runs `fn` when the computer has room for it. */
export async function withDevSlot<T>(
  fn: () => Promise<T> | T,
  options: SlotOptions = {},
): Promise<T> {
  options.signal?.throwIfAborted();
  const env = options.env ?? process.env;
  const slotRoot = defaultSlotRoot(env);
  if (isSlotBypassed(env) || isInsideJob(slotRoot, env)) {
    return await fn();
  }

  const script = env.npm_lifecycle_event || undefined;
  const name =
    script ?? options.name ?? path.basename(process.argv[1] ?? "node");
  const cwd = options.cwd ?? process.cwd();
  const task = readTask(cwd);
  const request: JobRequest = {
    name,
    cwd,
    kind: [task.repository, script, options.kind ?? options.name ?? name].join(
      " ",
    ),
    taskStartedAt: task.since,
  };
  const maxMinutes =
    options.maxMinutes ??
    parsePositiveNumber(env.DEV_SLOT_MAX_MINUTES, "DEV_SLOT_MAX_MINUTES") ??
    DEFAULT_MAX_MINUTES;
  const stallMinutes =
    parsePositiveNumber(env.DEV_SLOT_STALL_MINUTES, "DEV_SLOT_STALL_MINUTES") ??
    DEFAULT_STALL_MINUTES;
  const maxJobs =
    parsePositiveInteger(env.DEV_SLOT_MAX, "DEV_SLOT_MAX") ?? DEFAULT_MAX_JOBS;

  const place = joinQueue({
    slotRoot,
    request,
    maxJobs,
    admitted:
      env.RIPSAW_ACTIVE === "1" &&
      !env.DEV_SLOT_ROOT?.trim() &&
      !env.DEV_SLOT_MAX?.trim(),
  });
  let watch: { end: () => void } | undefined;
  let left = false;
  const leave = () => {
    if (!left) {
      left = true;
      watch?.end();
      place.leave();
    }
  };
  process.on("exit", leave);
  const before = {
    DEV_SLOT_HELD: process.env.DEV_SLOT_HELD,
    DEV_SLOT_PAUSE_FILE: process.env.DEV_SLOT_PAUSE_FILE,
  };
  try {
    await waitForStart(place.tryStart, slotRoot, options.signal);
    watch = startWatch({
      jobFile: place.jobFile,
      stallMs: stallMinutes * MINUTE_MS,
      stallMessage: `[dev-slot] stopped "${name}", because it stalled: it used almost no processor and started no process for ${stallMinutes} min. Give a job that only waits for so long DEV_SLOT_STALL_MINUTES.`,
      limitMs: maxMinutes * MINUTE_MS,
      limitMessage: `[dev-slot] stopped "${name}" after ${maxMinutes} min, its time limit. It probably hangs. Give a job that needs longer --max-minutes N or DEV_SLOT_MAX_MINUTES.`,
    });
    process.env.DEV_SLOT_HELD = slotRoot;
    // A job that waits for another job writes this file for that time. It then
    // takes no place, its time limit does not run and it cannot stall.
    process.env.DEV_SLOT_PAUSE_FILE = pauseFile(place.jobFile);
    const result = await fn();
    // A command can answer the stop signal with a normal end.
    if (existsSync(stopFile(place.jobFile))) {
      throw new Error("The queue stopped this job, so it has no result.");
    }
    return result;
  } finally {
    for (const [variable, value] of Object.entries(before)) {
      if (value === undefined) {
        delete process.env[variable];
      } else {
        process.env[variable] = value;
      }
    }
    process.off("exit", leave);
    leave();
  }
}

async function runCommandInSlot({
  command,
  args,
  niceLevel,
  options,
}: {
  command: string;
  args: string[];
  niceLevel: number;
  options: SlotOptions;
}): Promise<number> {
  return await withDevSlot(
    async () => {
      const childEnv: NodeJS.ProcessEnv = { ...process.env };
      if (!isSlotBypassed(childEnv)) {
        const localWorkers = resolveLocalWorkers(childEnv) ?? 2;
        const threadCap = String(Math.max(2, localWorkers * 2));
        childEnv.RAYON_NUM_THREADS ??= threadCap;
        childEnv.UV_THREADPOOL_SIZE ??= threadCap;
      }
      const useNice =
        !isSlotBypassed(childEnv) &&
        niceLevel > 0 &&
        process.platform !== "win32" &&
        existsSync("/usr/bin/nice");
      const spawnCommand = useNice ? "/usr/bin/nice" : command;
      const spawnArgs = useNice
        ? ["-n", String(niceLevel), command, ...args]
        : args;

      const child = spawn(spawnCommand, spawnArgs, {
        stdio: "inherit",
        env: childEnv,
        shell: process.platform === "win32",
      });

      const forwardSignal = (signal: NodeJS.Signals) => {
        if (!child.killed) {
          child.kill(signal);
        }
      };
      const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
      for (const signal of signals) {
        process.on(signal, forwardSignal);
      }

      try {
        return await new Promise<number>((resolveExit) => {
          child.once("error", (error) => {
            process.stderr.write(
              `[dev-slot] failed to spawn ${command}: ${error.message}\n`,
            );
            resolveExit(127);
          });
          child.once("close", (code, signal) => {
            if (signal) {
              resolveExit(signal === "SIGINT" ? 130 : 143);
            } else {
              resolveExit(code ?? 1);
            }
          });
        });
      } finally {
        for (const signal of signals) {
          process.off(signal, forwardSignal);
        }
      }
    },
    {
      ...options,
      name: path.basename(command),
      // More arguments mostly select files, and the load then stays similar.
      kind: [command, ...args.slice(0, 2)].join(" "),
    },
  );
}

const describeLoad = ({ cores, memoryBytes }: Load) =>
  `${cores.toFixed(1)} cores ${(memoryBytes / GIB).toFixed(1)} GB`;

function describeJob(job: KnownJob): string {
  const { startedAt, requestedAt, measured, expected } = job;
  return [
    startedAt === null
      ? `  waits ${minutesSince(requestedAt)} min`
      : `  ${job.isPaused ? "is paused, started" : "runs"} ${minutesSince(startedAt)} min`,
    `pid ${job.pid}`,
    `expected ${describeLoad(expected)}`,
    ...(measured ? [`uses ${describeLoad(measured.now)}`] : []),
    job.cwd,
    job.name,
  ].join(" | ");
}

function showStatus(): void {
  const binary = ripsawPath(process.env);
  if (binary) {
    const status = spawnSync(binary, ["status"], { stdio: "inherit" });
    if (status.error) {
      throw status.error;
    }
    process.exitCode = status.status ?? 1;
    process.stdout.write("Local watchdogs and fallback queue:\n");
  }
  const slotRoot = defaultSlotRoot();
  const jobs = readJobs(slotRoot);
  process.stdout.write(
    jobs.length === 0
      ? `No jobs under ${slotRoot}\n`
      : `${jobs.map(describeJob).join("\n")}\n`,
  );
}

function usage(): never {
  process.stderr.write(
    "Usage:\n" +
      "  node scripts/dev-slot.ts run [--max-minutes N] [--nice N] [--] <command> [...args]\n" +
      "  node scripts/dev-slot.ts status\n",
  );
  process.exit(2);
}

function parseNice(raw = ""): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 0 || String(parsed) !== raw) {
    throw new Error(`--nice must be a non-negative integer, got "${raw}".`);
  }
  return parsed;
}

async function runCli(argv: string[]): Promise<void> {
  const name = argv.shift();
  if (name === "status") {
    showStatus();
    return;
  }
  if (name === undefined || !COMMANDS.includes(name)) {
    usage();
  }

  const options: SlotOptions = {};
  let niceLevel = DEFAULT_NICE;
  while (argv[0]?.startsWith("--")) {
    const flag = argv.shift();
    if (flag === "--") {
      break;
    }
    const value = argv.shift();
    if (!value) {
      usage();
    }
    if (flag === "--max-minutes") {
      options.maxMinutes = parsePositiveNumber(value, flag)!;
    } else if (flag === "--nice") {
      niceLevel = parseNice(value);
    } else if (flag !== "--limit") {
      usage();
    }
  }
  const command = argv.shift();
  if (!command) {
    usage();
  }
  scheduleScript(process.env.npm_lifecycle_event || path.basename(command));
  process.exit(
    await runCommandInSlot({ command, args: argv, niceLevel, options }),
  );
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  runCli(process.argv.slice(2)).catch((error) => {
    process.stderr.write(
      `[dev-slot] ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  });
}
