// The processes of a dev-slot job and the processor time that they use.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";

interface ProcessRow {
  parent: number;
  cpuSeconds: number;
}

const WINDOW_MS = 20_000;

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
  const table = execFileSync("ps", ["-axo", "pid=,ppid=,time="], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  return new Map(
    table
      .trim()
      .split("\n")
      .map((line): [number, ProcessRow] => {
        const [pid, parent, time = ""] = line.trim().split(/\s+/);
        return [
          Number(pid),
          {
            parent: Number(parent),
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

/**
 * Measures one job: its processor use in the last 20 s, and if it started a
 * process since the last measurement.
 */
export function createJobMeter(root: number, sample = readProcesses) {
  let previous = new Map<number, ProcessRow>();
  let cpuSeconds = 0;
  let history = [{ at: Date.now(), cpuSeconds: 0 }];
  return () => {
    const now = Date.now();
    const processes = sample();
    const tree = processTree(root, processes);
    for (const pid of tree) {
      const row = processes.get(pid);
      if (row) {
        // The first process can have worked before the watch started.
        const before = previous.get(pid) ?? (pid === root ? row : undefined);
        cpuSeconds += Math.max(0, row.cpuSeconds - (before?.cpuSeconds ?? 0));
      }
    }
    const startedProcess = tree.some((pid) => !previous.has(pid));
    previous = processes;
    history = [...history, { at: now, cpuSeconds }].filter(
      ({ at }) => at >= now - WINDOW_MS,
    );
    const first = history[0]!;
    const seconds = (now - first.at) / 1000;
    return {
      cores: seconds > 0 ? (cpuSeconds - first.cpuSeconds) / seconds : 0,
      startedProcess,
    };
  };
}
