// When the branch of a checkout started to ship. The queue of `dev-slot.ts`
// orders the jobs by it, so a pull request keeps its place from its first
// `pnpm run pr:ship` until the last check.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

/** Unix time in ms for each branch that shipped from this checkout. */
type ShipStarts = Record<string, number>;

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();

const shipFile = (cwd: string) =>
  git(
    cwd,
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    "dev-slot-ship.json",
  );

const currentBranch = (cwd: string) => git(cwd, "branch", "--show-current");

function readShipStarts(cwd: string): ShipStarts {
  try {
    return JSON.parse(readFileSync(shipFile(cwd), "utf8")) as ShipStarts;
  } catch {
    // No branch ships from here. The order of the queue must not stop a job.
    return {};
  }
}

/** Null when the current branch does not ship yet. */
export function readShipStart(cwd: string): number | null {
  const starts = readShipStarts(cwd);
  return Object.keys(starts).length > 0
    ? (starts[currentBranch(cwd)] ?? null)
    : null;
}

/** Keeps the first start of each branch, so a second try keeps its place. */
export function recordShipStart(cwd: string): void {
  const branch = currentBranch(cwd);
  const starts = readShipStarts(cwd);
  // Main and a detached HEAD cannot ship.
  if (branch && branch !== "main" && starts[branch] === undefined) {
    writeFileSync(
      shipFile(cwd),
      JSON.stringify({ ...starts, [branch]: Date.now() }),
    );
  }
}
