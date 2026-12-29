// Runs beside one dev-slot job and stops it when it stalls. Ripsaw has a time
// limit, but it does not see that a job hangs. This is a separate process,
// because a job can block its own event loop, as `spawnSync` does.
//
//   node scripts/dev-slot-watch.ts <pid> <options as JSON>
import { spawn } from "node:child_process";
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import timers from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createJobMeter, processTree } from "./dev-slot-load.ts";

const TICK_MS = 1000;
// A computer that sleeps makes one very long tick, and the job did not run then.
const LONGEST_TICK_MS = 5000;
const STOP_GRACE_MS = 5000;
// A stalled job still runs a few timers. Working jobs use far more than this.
const STALLED_CORES = 0.05;

/** Exists while the job waits for another one. It cannot stall in that time. */
export const pauseFile = (jobDir: string) => path.join(jobDir, "paused");
/** Exists from the moment that the watcher stops the job. */
export const stopFile = (jobDir: string) => path.join(jobDir, "stopping");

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

export async function stopTree(root: number): Promise<void> {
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
    await timers.setTimeout(200);
  }
  send(stopping, "SIGKILL");
}

interface WatchOptions {
  /** A folder for the signs between the job and its watcher. */
  jobDir: string;
  /** The longest time with almost no processor use and no new process. */
  stallMs: number;
  stallMessage: string;
}

export async function waitForStall(
  stallMs: number,
  sample: () =>
    { cores: number; startedProcess: boolean; paused: boolean } | undefined,
): Promise<boolean> {
  let quietMs = 0;
  let lastTick = Date.now();
  while (quietMs < stallMs) {
    await timers.setTimeout(TICK_MS);
    const now = Date.now();
    const tickMs = Math.min(Math.max(1, now - lastTick), LONGEST_TICK_MS);
    lastTick = now;
    const activity = sample();
    if (!activity) {
      return false;
    }
    const { cores, startedProcess, paused } = activity;
    quietMs =
      cores < STALLED_CORES && !startedProcess && !paused
        ? quietMs + tickMs
        : 0;
  }
  return true;
}

async function watch(
  pid: number,
  { jobDir, stallMs, stallMessage }: WatchOptions,
): Promise<void> {
  const measureJob = createJobMeter(pid);
  try {
    const stalled = await waitForStall(stallMs, () => {
      if (!isAlive(pid) || !existsSync(jobDir)) {
        return;
      }
      return { ...measureJob(), paused: existsSync(pauseFile(jobDir)) };
    });
    if (!stalled) {
      return;
    }
  } catch (error) {
    process.stderr.write(
      `[dev-slot] nothing stops this run when it stalls: ${(error as NodeJS.ErrnoException).code ?? "unknown error"}\n`,
    );
    return;
  }
  writeFileSync(stopFile(jobDir), "");
  process.stderr.write(`${stallMessage}\n`);
  await stopTree(pid);
}

export function startWatch(options: WatchOptions): { end: () => void } {
  const watcher = spawn(
    process.execPath,
    [
      fileURLToPath(import.meta.url),
      String(process.pid),
      JSON.stringify(options),
    ],
    // Its own process group, so Ctrl+C reaches the job and not the watcher.
    { detached: true, stdio: ["ignore", "ignore", "inherit"] },
  );
  watcher.on("error", (error: NodeJS.ErrnoException) => {
    process.stderr.write(
      `[dev-slot] nothing stops this run when it stalls: ${error.code ?? "unknown error"}\n`,
    );
  });
  watcher.unref();
  return {
    end() {
      // The job can end first, while a process that it started still runs. The
      // watcher then stays to stop that process.
      if (!existsSync(stopFile(options.jobDir))) {
        watcher.kill("SIGKILL");
      }
    },
  };
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const [pid, options = ""] = process.argv.slice(2);
  await watch(Number(pid), JSON.parse(options) as WatchOptions);
}
