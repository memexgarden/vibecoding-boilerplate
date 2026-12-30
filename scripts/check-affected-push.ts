// The pre-push hook runs this after check-ready-push.ts. When a push to the
// project's own repository starts CI, its commit must have a saved pass from
// `pnpm run pr:ready check` compared with a base on origin/main. This reads
// only local state and never runs checks or network calls. A failed lookup
// warns without raw error text and lets the push go on.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseGitHubRemote, type Decision } from "./check-ready-push.ts";
import { hasDraftCiWorkflow, loadProjectCiInputs } from "./ci-inputs.ts";

const ZERO_SHA = /^0+$/;

function git(cwd: string, ...args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.error) {
    throw result.error;
  }
  return result;
}

function isOnMain(cwd: string, sha: string): boolean {
  const { status, stderr } = git(
    cwd,
    "merge-base",
    "--is-ancestor",
    sha,
    "origin/main",
  );
  if (status !== 0 && status !== 1) {
    throw new Error(stderr.trim());
  }
  return status === 0;
}

function ownRepository(cwd: string) {
  const { status, stdout } = git(cwd, "config", "--get", "remote.origin.url");
  if (status !== 0) {
    return undefined;
  }
  return parseGitHubRemote(stdout);
}

/**
 * Offline rule for when the guard applies: an explicit `pushGuard` boolean in
 * `scripts/ci-inputs.project.json` wins; otherwise apply when the repository
 * has the Draft CI workflow that `pr:ready mode` checks offline.
 */
export function isPushGuardEnabled(cwd: string): boolean {
  const project = loadProjectCiInputs(cwd);
  if (project.pushGuard !== undefined) {
    return project.pushGuard;
  }
  return hasDraftCiWorkflow(cwd);
}

/**
 * The commit that passed `pr:ready check` compared with a base on origin/main,
 * or undefined when no valid pass is saved.
 */
function passedCommit(cwd: string): string | undefined {
  const { status, stdout, stderr } = git(
    cwd,
    "rev-parse",
    "--git-path",
    "pr-ready.json",
  );
  if (status !== 0) {
    throw new Error(stderr.trim());
  }
  const file = path.resolve(cwd, stdout.trim());
  if (!existsSync(file)) {
    return undefined;
  }
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Invalid record.");
  }
  const record = parsed as {
    head?: unknown;
    checks?: {
      check?: { status?: unknown; base?: unknown } | null;
    };
  };
  if (record.checks?.check?.status !== "passed") {
    return undefined;
  }
  if (
    typeof record.head !== "string" ||
    typeof record.checks.check.base !== "string"
  ) {
    return undefined;
  }
  return isOnMain(cwd, record.checks.check.base) ? record.head : undefined;
}

export function decideAffectedPush({
  env,
  stdin,
  remoteUrl,
  cwd,
}: {
  env: Record<string, string | undefined>;
  stdin: string;
  remoteUrl: string;
  cwd: string;
}): Decision {
  if (env.PR_READY_PUSH === "1") {
    return { allow: true };
  }
  const target = parseGitHubRemote(remoteUrl);
  if (!target) {
    return { allow: true };
  }
  try {
    const own = ownRepository(cwd);
    if (
      !own ||
      target.owner.toLowerCase() !== own.owner.toLowerCase() ||
      target.repo.toLowerCase() !== own.repo.toLowerCase()
    ) {
      return { allow: true };
    }
    if (!isPushGuardEnabled(cwd)) {
      return { allow: true };
    }
    for (const line of stdin.split("\n")) {
      const [, sha, ref] = line.trim().split(/\s+/);
      if (
        !sha ||
        !ref?.startsWith("refs/heads/") ||
        ZERO_SHA.test(sha) ||
        isOnMain(cwd, sha) ||
        passedCommit(cwd) === sha
      ) {
        continue;
      }
      return {
        allow: false,
        message: `Commit ${sha} has not passed the local checks. Run \`pnpm run pr:ready check\` on it, then push again.`,
      };
    }
  } catch {
    // Git output and the saved pass stay out of the message.
    return {
      allow: true,
      warning:
        "Could not check if the pushed commit passed the local checks, so the push goes on.",
    };
  }
  return { allow: true };
}

function readStdin(): string {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const decision = decideAffectedPush({
    env: process.env,
    stdin: readStdin(),
    remoteUrl: process.argv[3] ?? "",
    cwd: process.cwd(),
  });
  if (!decision.allow) {
    console.error(decision.message);
    process.exitCode = 1;
  } else if (decision.warning) {
    console.error(decision.warning);
  }
}
