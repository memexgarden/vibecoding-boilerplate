// Sends heavy local builds, checks, tests, and browser or simulator runs to
// Ripsaw, which decides when each one starts, for all worktrees and
// repositories on the computer. Without Ripsaw, and in CI, a job starts at
// once. A watcher stops a job that stalls.
//
// Usage:
//   node scripts/dev-slot.ts run [options] [--] <command> [...args]
//     --max-minutes N   the time limit for Ripsaw (default 60)
//     --nice N          the priority (default 10)
//   node scripts/dev-slot.ts status
//
// `heavy` and `bench`, the names of two former queues, mean `run`, and their
// option `--limit` has no effect.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  LIMITED_TASK,
  ripsawPath,
  submitScript,
  type JobLimits,
} from "./dev-slot-ripsaw.ts";
import { pauseFile, startWatch, stopFile } from "./dev-slot-watch.ts";

const GIB = 1024 ** 3;
const MINUTE_MS = 60_000;
const DEFAULT_NICE = 10;
// A mobile run also builds both apps, which took 32 minutes in total under load.
const DEFAULT_MAX_MINUTES = 60;
// Test runs and app builds that worked were quiet for less than one minute.
const DEFAULT_STALL_MINUTES = 5;
const COMMANDS = ["run", "heavy", "bench"];

export interface HardwareProfile {
  totalMemBytes?: number;
  parallelism?: number;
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

/** The time limit of a job that names none. */
export function resolveMaxMinutes(env: NodeJS.ProcessEnv = process.env) {
  return (
    parsePositiveNumber(env.DEV_SLOT_MAX_MINUTES, "DEV_SLOT_MAX_MINUTES") ??
    DEFAULT_MAX_MINUTES
  );
}

/**
 * Continues this script as a job of Ripsaw. Call it from CLI entry points
 * before any side effects, because the script starts again from its first line.
 * A script inside a job is part of that job. There it cannot wait for its turn,
 * so a script with `maxJobs` stops with an error inside another job.
 */
export function scheduleScript(
  task: string,
  { maxMinutes = resolveMaxMinutes(), maxJobs }: Partial<JobLimits> = {},
): void {
  if (process.env.RIPSAW_ACTIVE === "1") {
    // A job inside a job does not wait, so Ripsaw cannot apply the limit there.
    if (
      maxJobs !== undefined &&
      process.env[LIMITED_TASK] !== task &&
      !isSlotBypassed()
    ) {
      throw new Error(
        `Start "${task}" outside other Ripsaw jobs. It waits for its turn by itself.`,
      );
    }
    // Only this script was admitted, and not the scripts that it starts.
    delete process.env[LIMITED_TASK];
    return;
  }
  const binary = ripsawPath(process.env);
  if (binary) {
    submitScript(binary, task, { maxMinutes, maxJobs });
  }
}

/** Runs `fn`, and stops this process and all that it started if it stalls. */
export async function withStallWatch<T>(
  fn: () => Promise<T> | T,
  // Leave out arguments, they can hold secrets.
  name = process.env.npm_lifecycle_event ??
    path.basename(process.argv[1] ?? "node"),
): Promise<T> {
  // Windows cannot measure one job. A job inside a job has a watcher.
  if (
    isSlotBypassed() ||
    process.platform === "win32" ||
    process.env.DEV_SLOT_PAUSE_FILE
  ) {
    return await fn();
  }
  const stallMinutes =
    parsePositiveNumber(
      process.env.DEV_SLOT_STALL_MINUTES,
      "DEV_SLOT_STALL_MINUTES",
    ) ?? DEFAULT_STALL_MINUTES;
  const jobDir = mkdtempSync(path.join(os.tmpdir(), "dev-slot-"));
  const watch = startWatch({
    jobDir,
    stallMs: stallMinutes * MINUTE_MS,
    stallMessage: `[dev-slot] stopped "${name}", because it stalled: it used almost no processor and started no process for ${stallMinutes} min. Give a job that only waits for so long DEV_SLOT_STALL_MINUTES.`,
  });
  const leave = () => {
    watch.end();
    rmSync(jobDir, { recursive: true, force: true });
  };
  process.on("exit", leave);
  // A job that waits for another job writes this file for that time.
  process.env.DEV_SLOT_PAUSE_FILE = pauseFile(jobDir);
  try {
    const result = await fn();
    // A command can answer the stop signal with a normal end.
    if (existsSync(stopFile(jobDir))) {
      throw new Error("The watcher stopped this job, so it has no result.");
    }
    return result;
  } finally {
    delete process.env.DEV_SLOT_PAUSE_FILE;
    process.off("exit", leave);
    leave();
  }
}

async function runCommand(
  command: string,
  args: string[],
  niceLevel: number,
): Promise<number> {
  return await withStallWatch(async () => {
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
  }, path.basename(command));
}

function showStatus(): void {
  const binary = ripsawPath(process.env);
  if (!binary) {
    process.stdout.write(
      "No job waits, because Ripsaw is not installed or not in use here.\n",
    );
    return;
  }
  const status = spawnSync(binary, ["status"], { stdio: "inherit" });
  if (status.error) {
    throw status.error;
  }
  process.exitCode = status.status ?? 1;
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

  let maxMinutes = resolveMaxMinutes();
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
      maxMinutes = parsePositiveNumber(value, flag)!;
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
  scheduleScript(process.env.npm_lifecycle_event || path.basename(command), {
    maxMinutes,
  });
  process.exit(await runCommand(command, argv, niceLevel));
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
