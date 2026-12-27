// Only the script and its label go into Ripsaw history. Arguments can
// contain credentials, so carry them through the environment and remove
// them before starting the actual command.
import { accessSync, constants, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export function ripsawPath(env: NodeJS.ProcessEnv): string | undefined {
  if (
    process.platform === "win32" ||
    !process.execve ||
    env.DEV_SLOT_ROOT?.trim() ||
    env.DEV_SLOT_MAX?.trim() ||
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

export function submitScript(
  binary: string,
  project: string,
  task: string,
): void {
  const args = JSON.stringify([...process.execArgv, ...process.argv.slice(1)]);
  // A large lint file list can exceed the limit for one environment value.
  // Leave it with the regular slot queue in that case.
  if (Buffer.byteLength(args) > 120 * 1024) {
    return;
  }
  const label = [project, task]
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
      "--",
      process.execPath,
      fileURLToPath(import.meta.url),
    ],
    {
      ...process.env,
      DEV_SLOT_ARGV: args,
    },
  );
}

if (import.meta.main) {
  const args = JSON.parse(process.env.DEV_SLOT_ARGV ?? "null") as
    string[] | null;
  if (!args || process.env.RIPSAW_ACTIVE !== "1") {
    throw new Error("Expected a Ripsaw job with script arguments.");
  }
  delete process.env.DEV_SLOT_ARGV;
  process.execve!(process.execPath, [process.execPath, ...args], process.env);
}
