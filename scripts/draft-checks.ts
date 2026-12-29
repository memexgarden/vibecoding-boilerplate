// Lints the source files that a draft pull request changes. The workflow
// `draft-checks.yml` runs it on the merge commit that GitHub makes.
//
// It covers the whole pull request, not only the last push. A new push cancels
// the run of the push before it, so the files of that push would get no check.
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fail, git } from "./template-files.ts";

// The directories that `pnpm run lint` covers.
const LINTED = [
  "server",
  "client",
  "common",
  "scripts",
  "testing",
  ".agents/hooks",
  "lint",
];
const SOURCE = /\.[cm]?[jt]sx?$/;

/** The files to lint, from the first parent of the merge commit at `HEAD`. */
export function changedSources(root: string): string[] {
  const merge = git({
    root,
    args: ["rev-parse", "--verify", "--quiet", "HEAD^2"],
    allowFailure: true,
  });
  if (merge.status !== 0) {
    fail("HEAD is not the merge commit of a pull request.");
  }
  return git({
    root,
    args: [
      "diff",
      "--no-renames",
      "--diff-filter=AMT",
      "--name-only",
      "-z",
      "HEAD^1",
      "HEAD",
      "--",
      ...LINTED,
    ],
  })
    .stdout.split("\0")
    .filter((file) => SOURCE.test(file));
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const files = changedSources(process.cwd());
  console.log(`Changed source files to lint: ${files.length}.`);
  if (files.length > 0) {
    const result = spawnSync(
      process.execPath,
      // Without the flag, oxlint fails when it ignores each file, such as in a
      // change of only copied coss parts.
      ["lint/run-oxlint.ts", "--no-error-on-unmatched-pattern", ...files],
      { stdio: "inherit" },
    );
    if (result.error) {
      fail(result.error.message);
    }
    process.exitCode = result.status ?? 1;
  }
}
