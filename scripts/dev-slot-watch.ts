// Runs beside one dev-slot job. It measures the job and the computer, and it
// stops the job at its time limit. This is a separate process, because a job
// can block its own event loop, as `spawnSync` does.
//
//   node scripts/dev-slot-watch.ts <pid> <limit-ms> <job-file> <message>
import { execFileSync, spawn } from "node:child_process";
import { existsSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  createFreeMeter,
  createJobMeter,
  processTree,
  type Load,
} from "./dev-slot-load.ts";

const TICK_MS = 1000;
// A computer that sleeps makes one very long tick, and the job did not run then.
const LONGEST_TICK_MS = 5000;
const STOP_GRACE_MS = 5000;

/** What the watcher writes beside the file of its job. */
export interface Measured {
  at: number;
  now: Load;
  whole: Load;
  free: Load | null;
}

export const measuredFile = (jobFile: string) => `${jobFile}.measured`;
export const pauseFile = (jobFile: string) => `${jobFile}.paused`;
/** Exists while the watcher stops the job. */
export const stopFile = (jobFile: string) => `${jobFile}.stopping`;

export function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function send(pids: Iterable<number>, signal: NodeJS.Signals): void {
  for (const pid of pids) {
    try {
      process.kill(pid, signal);
    } catch {
      // The process ended by itself.
    }
  }
}

async function stopTree(root: number): Promise<void> {
  if (process.platform === "win32") {
    execFileSync("taskkill", ["/T", "/F", "/PID", String(root)]);
    return;
  }
  const stopping = new Set(processTree(root));
  send(stopping, "SIGTERM");
  const deadline = Date.now() + STOP_GRACE_MS;
  while (Date.now() < deadline) {
    if (![...stopping].some(isAlive)) {
      return;
    }
    // A process can start another one while it stops.
    for (const pid of [...stopping].flatMap((parent) => processTree(parent))) {
      stopping.add(pid);
    }
    await delay(200);
  }
  send(stopping, "SIGKILL");
}

async function watch(
  pid: number,
  limitMs: number,
  jobFile: string,
  message: string,
): Promise<void> {
  const measureJob = createJobMeter(pid);
  const measureFree = createFreeMeter();
  let canMeasure = true;
  let ranMs = 0;
  let lastTick = Date.now();
  while (ranMs < limitMs) {
    await delay(Math.min(TICK_MS, limitMs - ranMs));
    if (!isAlive(pid) || !existsSync(jobFile)) {
      return;
    }
    const now = Date.now();
    if (!existsSync(pauseFile(jobFile))) {
      ranMs += Math.min(Math.max(1, now - lastTick), LONGEST_TICK_MS);
    }
    lastTick = now;
    if (canMeasure) {
      try {
        const measured: Measured = {
          at: now,
          ...measureJob(),
          free: measureFree(),
        };
        const file = measuredFile(jobFile);
        writeFileSync(`${file}.tmp`, JSON.stringify(measured));
        renameSync(`${file}.tmp`, file);
      } catch (error) {
        // The time limit must hold also when the load cannot be read.
        canMeasure = false;
        process.stderr.write(
          `[dev-slot] cannot measure the load of this job: ${(error as NodeJS.ErrnoException).code ?? "unknown error"}\n`,
        );
      }
    }
  }
  writeFileSync(stopFile(jobFile), "");
  process.stderr.write(`${message}\n`);
  await stopTree(pid);
}

export function startWatch({
  limitMs,
  jobFile,
  message,
}: {
  limitMs: number;
  jobFile: string;
  message: string;
}): { end: () => void } {
  const watcher = spawn(
    process.execPath,
    [
      fileURLToPath(import.meta.url),
      String(process.pid),
      String(Math.ceil(limitMs)),
      jobFile,
      message,
    ],
    // Its own process group, so Ctrl+C reaches the job and not the watcher.
    { detached: true, stdio: ["ignore", "ignore", "inherit"] },
  );
  watcher.on("error", (error: NodeJS.ErrnoException) => {
    process.stderr.write(
      `[dev-slot] this run has no time limit: ${error.code ?? "unknown error"}\n`,
    );
  });
  watcher.unref();
  return {
    end() {
      // The job can end first, while a process that it started still runs. The
      // watcher then stays to stop that process.
      if (!existsSync(stopFile(jobFile))) {
        watcher.kill("SIGKILL");
      }
    },
  };
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const [pid, limitMs, jobFile = "", message = ""] = process.argv.slice(2);
  await watch(Number(pid), Number(limitMs), jobFile, message);
}
