// When the branch of a checkout started to ship. The queue of `dev-slot.ts`
// orders the jobs by it, so a pull request keeps its place from its first
// `pnpm run pr:ship` until the last check.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, statSync } from "node:fs";
import path from "node:path";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();

/** The age of this file is the start. Null for main and for a detached HEAD. */
export function shipFile(cwd: string): string | null {
  const branch = git(cwd, "branch", "--show-current");
  return branch && branch !== "main"
    ? path.join(
        git(
          cwd,
          "rev-parse",
          "--path-format=absolute",
          "--git-path",
          "dev-slot-ship",
        ),
        // A name can be too long for a file, or differ only in its case.
        createHash("sha256").update(branch).digest("hex").slice(0, 16),
      )
    : null;
}

/** Unix time in ms, or null when the current branch does not ship yet. */
export function readShipStart(cwd: string): number | null {
  try {
    const file = shipFile(cwd);
    return file ? statSync(file).mtimeMs : null;
  } catch {
    // Not a Git folder, or no such file. The order must not stop a job.
    return null;
  }
}

/** Keeps the first start of each branch, so a second try keeps its place. */
export function recordShipStart(cwd: string): void {
  const file = shipFile(cwd);
  if (file) {
    mkdirSync(path.dirname(file), { recursive: true });
    // Creates the file, but does not change the age of an existing one.
    closeSync(openSync(file, "a"));
  }
}
