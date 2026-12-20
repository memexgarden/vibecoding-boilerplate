import {
  readSavedRecord,
  writeSavedRecord,
  type CheckRecord,
  type PassedHeads,
  type PassedInputs,
} from "./pr-ready-checks.ts";
import { fail, git } from "./template-files.ts";

export const root = process.cwd();
export const command = (...args: string[]) => git({ root, args });

export const clean = () => {
  if (command("status", "--porcelain").stdout) {
    fail("Commit the changes first. The working tree is not clean.");
  }
};
export const head = () => command("rev-parse", "HEAD").stdout;
export const containsMain = () =>
  git({
    root,
    args: ["merge-base", "--is-ancestor", "origin/main", "HEAD"],
    allowFailure: true,
  }).status === 0;
export const recordFile = () =>
  command("rev-parse", "--git-path", "pr-ready.json").stdout;
export function recordOfHead(): CheckRecord | undefined {
  const value = readSavedRecord(recordFile());
  return value?.head === head() ? value : undefined;
}
export function record<Name extends keyof CheckRecord["checks"]>(
  name: Name,
  result: CheckRecord["checks"][Name],
  passedInputs?: PassedInputs,
  passedHeads?: PassedHeads,
) {
  writeSavedRecord({
    file: recordFile(),
    head: head(),
    name,
    result,
    ...(passedInputs !== undefined ? { passedInputs } : {}),
    ...(passedHeads !== undefined ? { passedHeads } : {}),
  });
}
