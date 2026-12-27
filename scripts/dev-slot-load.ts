// The processor and memory that dev-slot jobs use and that is free.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import process from "node:process";

export interface Load {
  cores: number;
  memoryBytes: number;
}

interface ProcessRow {
  parent: number;
  memoryBytes: number;
  cpuSeconds: number;
}

const WINDOW_MS = 20_000;
// Less time than this says little about the load of the next minutes.
const MIN_WINDOW_MS = 5000;

/** Reads the `time` column of `ps`: `[[dd-]hh:]mm:ss[.cc]`. */
export function parseCpuTime(text: string): number {
  const [time = "", days = "0"] = text.split("-").toReversed();
  const seconds = time
    .split(":")
    .map(Number)
    .reduce((total, part) => total * 60 + part, 0);
  return Number(days) * 24 * 60 * 60 + seconds;
}

/**
 * The processor time of a process. `ps` of Linux has whole seconds only, so a
 * job that does almost nothing would look busy for the second that it reaches.
 */
function readCpuSeconds(pid: number, psTime: string): number {
  if (process.platform === "linux") {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "latin1");
      // The name is in parentheses and can hold spaces. The numbers follow it.
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      // User and system time, in the hundredths of a second of Linux.
      return (Number(fields[11]) + Number(fields[12])) / 100;
    } catch {
      // The process ended by itself.
    }
  }
  return parseCpuTime(psTime);
}

/** Every process of this computer. Windows has no `ps`, so it is empty there. */
export function readProcesses(): Map<number, ProcessRow> {
  if (process.platform === "win32") {
    return new Map();
  }
  const table = execFileSync("ps", ["-axo", "pid=,ppid=,rss=,time="], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  return new Map(
    table
      .trim()
      .split("\n")
      .map((line): [number, ProcessRow] => {
        const [pid, parent, rss, time = ""] = line.trim().split(/\s+/);
        return [
          Number(pid),
          {
            parent: Number(parent),
            memoryBytes: Number(rss) * 1024,
            cpuSeconds: readCpuSeconds(Number(pid), time),
          },
        ];
      }),
  );
}

/** A process and all that it started, without the process that asks. */
export function processTree(
  root: number,
  processes = readProcesses(),
): number[] {
  const tree = [root];
  for (const parent of tree) {
    for (const [pid, row] of processes) {
      if (row.parent === parent && pid !== process.pid) {
        tree.push(pid);
      }
    }
  }
  return tree;
}

/** The processes that started this one, or none when they cannot be read. */
export function ancestorPids(): Set<number> {
  let processes: Map<number, ProcessRow>;
  try {
    processes = readProcesses();
  } catch {
    return new Set();
  }
  const ancestors = new Set<number>();
  let pid = processes.get(process.pid)?.parent;
  while (pid !== undefined && pid > 1 && !ancestors.has(pid)) {
    ancestors.add(pid);
    pid = processes.get(pid)?.parent;
  }
  return ancestors;
}

const perSecond = (used: number, ms: number) =>
  ms > 0 ? used / (ms / 1000) : 0;

/**
 * Measures one job: its average processor use, its highest memory, and if it
 * started a process since the last measurement.
 */
export function createJobMeter(root: number) {
  const startedAt = Date.now();
  let previous = new Map<number, ProcessRow>();
  let memoryPeak = 0;
  let cpuSeconds = 0;
  let history = [{ at: startedAt, cpuSeconds: 0 }];
  return () => {
    const now = Date.now();
    const processes = readProcesses();
    let memoryBytes = 0;
    const tree = processTree(root, processes);
    for (const pid of tree) {
      const row = processes.get(pid);
      if (row) {
        memoryBytes += row.memoryBytes;
        // The first process used its earlier time while it waited in the queue.
        const before = previous.get(pid) ?? (pid === root ? row : undefined);
        cpuSeconds += Math.max(0, row.cpuSeconds - (before?.cpuSeconds ?? 0));
      }
    }
    const startedProcess = tree.some((pid) => !previous.has(pid));
    previous = processes;
    memoryPeak = Math.max(memoryPeak, memoryBytes);
    history = [...history, { at: now, cpuSeconds }].filter(
      ({ at }) => at >= now - WINDOW_MS,
    );
    const first = history[0]!;
    return {
      now: {
        cores: perSecond(cpuSeconds - first.cpuSeconds, now - first.at),
        memoryBytes,
      },
      whole: {
        cores: perSecond(cpuSeconds, now - startedAt),
        memoryBytes: memoryPeak,
      },
      startedProcess,
    };
  };
}

function readFreeMemory(): number {
  if (process.platform === "darwin") {
    // `os.freemem()` leaves out the memory that macOS gives back on demand.
    const level = execFileSync("sysctl", ["-n", "kern.memorystatus_level"], {
      encoding: "utf8",
    });
    return (Number(level) / 100) * os.totalmem();
  }
  return process.availableMemory();
}

/**
 * Measures what was free in the last 20 s: the average of the processor and the
 * lowest memory. It is null while the time is too short to say.
 */
export function createFreeMeter() {
  let samples: { at: number; idle: number; total: number; memory: number }[] =
    [];
  return (): Load | null => {
    const now = Date.now();
    const sample = { at: now, idle: 0, total: 0, memory: readFreeMemory() };
    for (const { times } of os.cpus()) {
      sample.idle += times.idle;
      for (const time of Object.values(times)) {
        sample.total += time;
      }
    }
    samples = [...samples, sample].filter(({ at }) => at >= now - WINDOW_MS);
    const first = samples[0]!;
    if (now - first.at < MIN_WINDOW_MS || sample.total <= first.total) {
      return null;
    }
    return {
      cores:
        ((sample.idle - first.idle) / (sample.total - first.total)) *
        os.cpus().length,
      memoryBytes: Math.min(...samples.map(({ memory }) => memory)),
    };
  };
}
