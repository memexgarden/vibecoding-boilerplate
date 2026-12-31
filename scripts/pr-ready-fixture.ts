// The project that the pr-ready tests run in: a Git origin, a clone of it
// for main, and a feature branch with the scripts, plus fake pnpm and gh.
import { runTestCommand } from "./test-command.ts";
import { mkdirSync, writeFileSync, readFileSync, chmodSync } from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { copyPullRepository, env, git } from "./pr-repository-fixture.ts";

const commit = (cwd: string, file: string, text: string) => {
  mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  writeFileSync(path.join(cwd, file), text);
  git(cwd, "add", ".");
  git(cwd, "commit", "-m", "Change");
};

export function setup(t: TestContext) {
  const { dir, root, upstream } = copyPullRepository(
    t,
    "https://github.com/example/project.git",
  );
  const bin = path.join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(
    path.join(bin, "pnpm"),
    '#!/bin/sh\nprintf "%s\\n" "$*" >> "$CALLS"\n[ "$*" = "run review:local" ] && exit "${REVIEW_STATUS:-0}"\n[ -n "$FAIL_CMD" ] && [ "$*" = "$FAIL_CMD" ] && exit 1\ncase "$*" in "run ci:checks"|"run ci:checks:fast") [ -n "$FAIL_CHECK" ] && exit 1;; esac\nexit 0\n',
  );
  chmodSync(path.join(bin, "pnpm"), 0o755);
  writeFileSync(
    path.join(bin, "gh"),
    '#!/bin/sh\nprintf "%s\\n" "$*" >> "$GH_CALLS"\n[ -n "$FAIL_GH" ] && exit 1\ncase "$*" in\n*"/pulls?"*) cat "$PULL";;\n*"/ci.yml/runs?"*) cat "$RUNS";;\n*"/jobs?"*) id=$(printf "%s" "$*" | sed -n "s|.*runs/\\([0-9]*\\)/jobs.*|\\1|p"); if [ -f "$JOBS.$id" ]; then cat "$JOBS.$id"; else cat "$JOBS"; fi;;\n*"/issues?"*) printf "%s" "${OPEN_ISSUES:-[]}";;\n"pr ready "*) exit 0;;\n*) exit 2;;\nesac\n',
  );
  chmodSync(path.join(bin, "gh"), 0o755);
  const calls = path.join(dir, "calls");
  const ghCalls = path.join(dir, "gh-calls");
  const pull = path.join(dir, "pull.json");
  const runs = path.join(dir, "runs.json");
  const jobs = path.join(dir, "jobs.json");
  writeFileSync(pull, "[]");
  const publish = (sourceHead = git(root, "rev-parse", "HEAD")) => {
    writeFileSync(
      pull,
      JSON.stringify([
        {
          number: 1,
          draft: true,
          title: "Add a file",
          body: "",
          html_url: "https://github.com/example/project/pull/1",
          head: { sha: sourceHead },
        },
      ]),
    );
    writeFileSync(
      runs,
      JSON.stringify({
        workflow_runs: [
          {
            id: 11,
            run_number: 12,
            head_sha: "e".repeat(40),
            html_url: "https://github.com/example/project/actions/runs/11",
            pull_requests: [{ number: 1 }],
          },
        ],
      }),
    );
    writeFileSync(
      jobs,
      JSON.stringify({
        jobs: ["Browser tests and live start"].map((label) => ({
          name: `${label} (${sourceHead})`,
          status: "completed",
          conclusion: "success",
        })),
      }),
    );
  };
  const run = (step: string, extra: Record<string, string> = {}) => {
    const result = runTestCommand(
      process.execPath,
      ["scripts/pr-ready.ts", step],
      {
        cwd: root,
        env: {
          ...env,
          PATH: `${bin}${path.delimiter}${env.PATH}`,
          CALLS: calls,
          GH_CALLS: ghCalls,
          PULL: pull,
          RUNS: runs,
          JOBS: jobs,
          ...extra,
        },
      },
    );
    return { status: result.status, output: result.stdout + result.stderr };
  };
  return {
    root,
    upstream,
    git,
    commit,
    run,
    calls,
    ghCalls,
    publish,
    jobs,
    runs,
    record: () =>
      JSON.parse(readFileSync(path.join(root, ".git/pr-ready.json"), "utf8")),
  };
}
