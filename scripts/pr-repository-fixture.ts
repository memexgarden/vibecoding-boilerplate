import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, type TestContext } from "node:test";
import { commandLimit } from "./test-command.ts";

export const env: NodeJS.ProcessEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Person",
  GIT_AUTHOR_EMAIL: "person@example.test",
  GIT_COMMITTER_NAME: "Person",
  GIT_COMMITTER_EMAIL: "person@example.test",
};
export const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, {
    ...commandLimit,
    cwd,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

let seed: string | undefined;
after(() => {
  if (seed) {
    rmSync(seed, { recursive: true, force: true });
  }
});

function createSeed(dir: string) {
  const origin = path.join(dir, "origin.git");
  const upstream = path.join(dir, "upstream");
  const root = path.join(dir, "project");
  git(dir, "init", "--bare", "--initial-branch=main", origin);
  git(dir, "clone", origin, upstream);
  writeFileSync(path.join(upstream, "file.txt"), "start\n");
  git(upstream, "add", ".");
  git(upstream, "commit", "-m", "Start");
  git(upstream, "push", "origin", "main");
  git(dir, "clone", origin, root);
  git(root, "switch", "-c", "feature/trial");
  mkdirSync(path.join(root, "scripts"));
  for (const file of [
    "pr-ready.ts",
    "pr-remote.ts",
    "pr-ready-checks.ts",
    "pr-ready-evidence.ts",
    "pr-ready-state.ts",
    "pr-intent.ts",
    "regression-test.ts",
    "merge-queue.ts",
    "queued-review.ts",
    "ci-inputs.ts",
    "check-app-test-inputs.ts",
    "incremental-tests.ts",
    "incremental-test-store.ts",
    "agent-review-constants.ts",
    "agent-review-local-pass.ts",
    "agent-review-shared.ts",
    "agent-review-types.ts",
    "template-files.ts",
    "github-repository.ts",
    "check-black-box-coverage.ts",
  ]) {
    cpSync(new URL(file, import.meta.url), path.join(root, "scripts", file));
  }
  git(root, "add", ".");
  git(root, "commit", "-m", "Add script");
  // The upstream clone must push into its own copy of the remote.
  git(upstream, "remote", "set-url", "origin", "../origin.git");
}

export function copyPullRepository(t: TestContext, url: string) {
  if (!seed) {
    seed = mkdtempSync(path.join(os.tmpdir(), "pr-seed-"));
    createSeed(seed);
  }
  const dir = mkdtempSync(path.join(os.tmpdir(), "pr-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(seed, dir, { recursive: true });
  const origin = path.join(dir, "origin.git");
  const upstream = path.join(dir, "upstream");
  const root = path.join(dir, "project");
  git(root, "remote", "set-url", "origin", url);
  git(root, "config", `url.${origin}.insteadOf`, url);
  return { dir, origin, upstream, root };
}
