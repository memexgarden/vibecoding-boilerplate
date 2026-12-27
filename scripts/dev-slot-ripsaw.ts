// Only the script and its label go into Ripsaw history. Arguments can
// contain credentials, so carry them through the environment and remove
// them before starting the actual command.
import { execFileSync } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export function ripsawPath(env: NodeJS.ProcessEnv): string | undefined {
  if (
    process.platform === "win32" ||
    !process.execve ||
    env.CI === "true" ||
    env.DEV_SLOT_BYPASS === "1"
  ) {
    return undefined;
  }
  for (const dir of (env.PATH ?? "").split(path.delimiter)) {
    if (!path.isAbsolute(dir)) {
      continue;
    }
    const candidate = path.join(dir, "ripsaw");
    try {
      if (!statSync(candidate, { throwIfNoEntry: false })?.isFile()) {
        continue;
      }
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch (error) {
      if (
        !["EACCES", "ENOTDIR", "ELOOP"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        )
      ) {
        throw error;
      }
    }
  }
  return undefined;
}

export interface JobLimits {
  /** Ripsaw stops the job after this time. */
  maxMinutes: number;
  /** The most jobs with this name at one time, in all worktrees. */
  maxJobs?: number | undefined;
}

/** The folder name of the main checkout, so all worktrees share job names. */
function repositoryName(cwd: string): string {
  try {
    const gitDir = execFileSync(
      "git",
      ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    return path.basename(path.dirname(gitDir));
  } catch {
    return path.basename(cwd);
  }
}

const ARGUMENTS = "DEV_SLOT_ARGV_";
// Linux limits one environment value to 128 KiB, so a long list of files needs
// several values.
const PART_LENGTH = 100_000;

export function submitScript(
  binary: string,
  task: string,
  { maxMinutes, maxJobs }: JobLimits,
): never {
  // Base64 has one byte for each character, so a part never splits a character.
  const args = Buffer.from(
    JSON.stringify([...process.execArgv, ...process.argv.slice(1)]),
  ).toString("base64");
  const parts: NodeJS.ProcessEnv = {};
  for (let start = 0; start < args.length; start += PART_LENGTH) {
    parts[ARGUMENTS + start / PART_LENGTH] = args.slice(
      start,
      start + PART_LENGTH,
    );
  }
  const label = [repositoryName(process.cwd()), task]
    .map((part) => part.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 55))
    .join(":");
  // Replace this process so interrupts, standard streams and exit codes
  // follow the foreground job. Only call this before the script does work.
  return process.execve!(
    binary,
    [
      binary,
      "run",
      "-j",
      label,
      "-t",
      `${Math.ceil(maxMinutes * 60)}s`,
      ...(maxJobs === undefined ? [] : ["--max-job", String(maxJobs)]),
      "--",
      process.execPath,
      fileURLToPath(import.meta.url),
    ],
    { ...process.env, ...parts },
  );
}

if (import.meta.main) {
  let args = "";
  for (let part = 0; ; part++) {
    const value = process.env[ARGUMENTS + part];
    if (value === undefined) {
      break;
    }
    args += value;
    delete process.env[ARGUMENTS + part];
  }
  if (!args || process.env.RIPSAW_ACTIVE !== "1") {
    throw new Error("Expected a Ripsaw job with script arguments.");
  }
  process.execve!(
    process.execPath,
    [
      process.execPath,
      ...(JSON.parse(Buffer.from(args, "base64").toString()) as string[]),
    ],
    process.env,
  );
}
