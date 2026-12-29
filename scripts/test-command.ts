import { spawnSync } from "node:child_process";

// These commands use local Git remotes and fake services. A timeout must
// fail the test even when the test expects the command to fail.
export const commandLimit = { timeout: 30_000, killSignal: "SIGKILL" } as const;

export function runTestCommand(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; timeout?: number },
) {
  const result = spawnSync(command, args, {
    ...commandLimit,
    ...options,
    encoding: "utf8",
  });
  if (result.error) {
    throw new Error(
      `${command} ${args.slice(0, 2).join(" ")} failed in ${options.cwd}: ${result.error.message}`,
      { cause: result.error },
    );
  }
  return result;
}
