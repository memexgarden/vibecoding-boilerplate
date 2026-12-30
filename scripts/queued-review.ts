import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PullRequest } from "./agent-review-types.ts";

/**
 * Whether a maintainer signed off the review of this revision, by the rules of
 * the agent review. TEMPLATE_MAINTAINERS must be in the environment.
 */
export function hasSignOff(
  repository: string,
  pull: PullRequest,
  env: NodeJS.ProcessEnv = process.env,
) {
  const dir = mkdtempSync(join(tmpdir(), "queued-review-"));
  try {
    const input = join(dir, "event.json");
    const output = join(dir, "output");
    writeFileSync(
      input,
      JSON.stringify({
        action: "ready_for_review",
        repository: { full_name: repository },
        pull_request: pull,
      }),
    );
    execFileSync(process.execPath, ["scripts/agent-review.ts", "plan"], {
      env: { ...env, GITHUB_EVENT_PATH: input, GITHUB_OUTPUT: output },
      stdio: "inherit",
    });
    return readFileSync(output, "utf8").split("\n").includes("mode=local");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
