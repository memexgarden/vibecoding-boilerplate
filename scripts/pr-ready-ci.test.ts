import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  localCiCommands,
  needsAppTests,
  needsBrowserTests,
  needsLiveStart,
  needsScriptTests,
} from "./pr-ready-checks.ts";

const workflow = readFileSync(
  new URL("../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);
const findMarkersAction = readFileSync(
  new URL("../.github/actions/find-markers/action.yml", import.meta.url),
  "utf8",
);
const blackBoxWorkflow = readFileSync(
  new URL("../.github/workflows/black-box-suite.yml", import.meta.url),
  "utf8",
);
// The project owns the schedule. It can change the schedule or delete the
// file, so the test reads the file only when it exists.
const scheduleFile = new URL(
  "../.github/workflows/black-box-schedule.yml",
  import.meta.url,
);
const job = (source: string, name: string): string => {
  const match = source.match(
    new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z-]+:\\n|$)`),
  );
  assert.ok(match, `Missing ${name} job`);
  return match[1]!;
};

test("only labeled drafts run CI, and ready runs skip unchanged jobs via shared input hashes", () => {
  assert.match(
    workflow.replace(/\s+/g, " "),
    /types: \[ ?opened, synchronize, reopened, ready_for_review, converted_to_draft, labeled,? ?\]/,
  );
  assert.doesNotMatch(
    workflow,
    /pull_request_target|workflow_dispatch|secrets\./,
  );
  // Only passes of hosted jobs make markers. A local record, also with
  // hosted-only jobs, never lets CI skip a job.
  assert.doesNotMatch(workflow, /pr-ready\.json|passedInputs|hostedOnly/);
  assert.match(workflow, /permissions:\n  contents: read/);
  assert.doesNotMatch(workflow, /\w+: write/);
  assert.match(
    workflow,
    /group: .*github\.run_id.*\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}-\$\{\{ github\.event\.pull_request\.draft && .*'draft-ci'.*'draft'\) \|\| 'ready' \}\}/,
  );
  const plan = job(workflow, "plan");
  assert.match(
    plan.slice(0, plan.indexOf("    steps:")),
    /if: \$\{\{ .*github\.event\.label\.name == 'remote-babysit'.*contains\(github\.event\.pull_request\.labels\.\*\.name, 'remote-babysit'\)\) \}\}/,
  );
  assert.match(plan, /run: node scripts\/ci-suite-inputs\.ts/);
  assert.match(plan, /uses: \.\/\.github\/actions\/find-markers/);
  assert.match(plan, /id: draft/);
  assert.match(plan, /github\.event\.action == 'ready_for_review'/);
  assert.match(plan, /run: node scripts\/passed-draft\.ts/);
  assert.doesNotMatch(findMarkersAction, /secrets\.|\w+: write/);
  assert.match(
    findMarkersAction,
    /id: lookup-browser\n      if: \$\{\{ github\.event_name == 'pull_request' && github\.run_attempt == 1 \}\}/,
  );
  assert.match(
    findMarkersAction,
    /id: lookup-live-start\n      if: \$\{\{ github\.event_name == 'pull_request' && github\.run_attempt == 1 \}\}/,
  );
  const block = job(workflow, "browser");
  const settings = block.slice(0, block.indexOf("    steps:"));
  assert.match(settings, /needs: plan\n/);
  assert.match(
    settings,
    /if: \$\{\{ \(needs\.plan\.outputs\.browser-passed != 'true' \|\| needs\.plan\.outputs\.live-start-passed != 'true'\) \}\}/,
  );
  assert.match(settings, /vars\.CI_RUNNER \|\| 'ubuntu-latest'/);
  assert.match(block, /persist-credentials: false/);
  assert.match(
    block,
    /name: Browser tests and live start \(\$\{\{ github\.event\.pull_request\.head\.sha/,
  );
  // A failed manual re-run on the same head blocks skipping despite an older marker.
  assert.match(
    findMarkersAction,
    /value: \$\{\{ \(steps\.lookup-browser\.outputs\.cache-hit == 'true' && steps\.latest-browser\.outputs\.blocked != 'true'\) \|\| steps\.lookup-main\.outputs\.browser-found == 'true' \}\}/,
  );
  assert.match(
    findMarkersAction,
    /value: \$\{\{ \(steps\.lookup-live-start\.outputs\.cache-hit == 'true' && steps\.latest-browser\.outputs\.blocked != 'true'\) \|\| steps\.lookup-main\.outputs\.live-start-found == 'true' \}\}/,
  );
  assert.ok(plan.includes("browser-key: ${{ steps.key.outputs.browser-key }}"));
  assert.ok(
    plan.includes("live-start-key: ${{ steps.key.outputs.live-start-key }}"),
  );
  assert.ok(findMarkersAction.includes("key: ${{ inputs.browser-key }}"));
  assert.ok(findMarkersAction.includes("key: ${{ inputs.live-start-key }}"));
  assert.ok(block.includes("key: ${{ needs.plan.outputs.browser-key }}"));
  assert.ok(block.includes("key: ${{ needs.plan.outputs.live-start-key }}"));
  assert.ok(
    block.indexOf("actions/cache/save") >
      block.indexOf("pnpm run test:live-start"),
  );
});

test("the black box suite runs on Railway read-only and notifies from GitHub runner", () => {
  assert.match(
    blackBoxWorkflow,
    /on:\n  workflow_call:\n    inputs:\n      scenario:/,
  );
  assert.match(
    blackBoxWorkflow,
    /concurrency:\n  group: black-box-\$\{\{ github\.ref \}\}\n  cancel-in-progress: false/,
  );
  assert.doesNotMatch(
    blackBoxWorkflow,
    /pull_request_target|secrets: inherit|run:.*\$\{\{ inputs\./,
  );
  // The only secret is the optional webhook, and only the report job reads it.
  assert.deepEqual(
    [...blackBoxWorkflow.matchAll(/secrets\.(\w+)/g)].map((match) => match[1]),
    ["BLACK_BOX_WEBHOOK_URL"],
  );
  const suite = job(blackBoxWorkflow, "black-box");
  assert.doesNotMatch(suite, /secrets\./);
  assert.match(
    suite,
    /vars\.BLACK_BOX_RUNNER \|\| vars\.CI_RUNNER \|\| 'ubuntu-latest'/,
  );
  assert.match(suite, /permissions:\n      contents: read/);
  assert.doesNotMatch(suite, /\w+: write/);
  assert.match(suite, /BLACK_BOX_SCENARIO: \$\{\{ inputs\.scenario \}\}/);
  assert.match(suite, /pnpm install --frozen-lockfile/);
  assert.match(suite, /ref: \$\{\{ github\.sha \}\}/);
  assert.match(suite, /pnpm run test:e2e/);
  assert.match(suite, /pnpm run test:e2e:install/);
  assert.match(suite, /E2E_WORKERS: ["']1["']/);
  assert.match(suite, /ci-revision\.json/);
  assert.match(suite, /trap .*kill -TERM/);
  assert.match(suite, /trap 'exit 143' TERM/);
  assert.match(
    suite,
    /if: \$\{\{ always\(\) \}\}\n +uses: actions\/upload-artifact/,
  );
  assert.match(suite, /path: testing\/e2e\/\.artifacts\//);
  assert.match(suite, /retention-days: 7/);
  assert.match(suite, /rm -rf -- "\$E2E_TMPDIR" testing\/e2e\/\.artifacts/);

  const notify = job(blackBoxWorkflow, "notify");
  assert.match(notify, /runs-on: ubuntu-latest/);
  assert.match(
    notify,
    /permissions:\n      contents: read\n      issues: write/,
  );
  assert.match(
    notify,
    /if: \$\{\{ always\(\) && github\.ref == 'refs\/heads\/main' && \(inputs\.scenario \|\| ''\) == '' \}\}/,
  );
  assert.match(
    notify,
    /BLACK_BOX_REPORT_PATH: testing\/e2e\/\.artifacts\/web\/summary\.md/,
  );
  assert.match(notify, /node scripts\/black-box-failure-issue\.ts/);
  assert.doesNotMatch(notify, /secrets\.|actions: read/);
});

test("the black box report runs on GitHub's runner with read access and sends only scheduled full runs", () => {
  const report = job(blackBoxWorkflow, "report");
  assert.match(report, /runs-on: ubuntu-latest/);
  assert.match(report, /needs: \[black-box\]/);
  // Not after `notify`, so that a report failure never stops the issue update.
  assert.doesNotMatch(report, /needs: .*notify/);
  assert.match(
    report,
    /if: \$\{\{ always\(\) && github\.ref == 'refs\/heads\/main' && \(inputs\.scenario \|\| ''\) == '' \}\}/,
  );
  assert.match(
    report,
    /permissions:\n      contents: read\n      actions: read\n/,
  );
  assert.doesNotMatch(report, /\w+: write|CI_RUNNER|pull_request/);
  assert.match(report, /ref: \$\{\{ github\.sha \}\}/);
  assert.match(report, /persist-credentials: false/);
  assert.match(
    report,
    /BLACK_BOX_WEBHOOK_URL: \$\{\{ github\.event_name == 'schedule' && secrets\.BLACK_BOX_WEBHOOK_URL \|\| '' \}\}/,
  );
  assert.match(report, /node scripts\/black-box-report\.ts/);
  // A rerun of an old run must never compare with a newer run.
  assert.match(report, /select\(\.workflow_run\.id < \$RUN_ID\)/);
  assert.match(report, /name: black-box-report\n/);
  assert.match(report, /retention-days: 30/);
});

test("the project's black box schedule calls the suite with the permissions and secret of its notify and report jobs", (t) => {
  if (!existsSync(scheduleFile)) {
    t.skip("The project has no black box schedule.");
    return;
  }
  const schedule = readFileSync(scheduleFile, "utf8");
  const caller = job(schedule, "black-box");
  assert.match(caller, /uses: \.\/\.github\/workflows\/black-box-suite\.yml/);
  assert.match(
    caller,
    /permissions:\n      contents: read\n      issues: write\n      actions: read/,
  );
  assert.match(caller, /scenario: \$\{\{ inputs\.scenario \|\| '' \}\}/);
  // The suite has the concurrency group. The same group in the caller would
  // make the run wait for itself.
  assert.doesNotMatch(schedule, /concurrency:/);
  assert.doesNotMatch(schedule, /pull_request_target|secrets: inherit/);
  // The caller passes only the named webhook secret to the suite.
  assert.deepEqual(
    [...schedule.matchAll(/secrets\.(\w+)/g)].map((match) => match[1]),
    ["BLACK_BOX_WEBHOOK_URL"],
  );
});

test("the merge queue tests the merged commit, and only repeats the names of the checks of the pull request", () => {
  assert.match(workflow, /  merge_group:\n    types: \[checks_requested\]/);
  // The queue finds the marker of a pull request with the same files.
  assert.match(
    findMarkersAction,
    /id: lookup-main\n      if: \$\{\{ github\.event_name != 'pull_request' && github\.run_attempt == 1 \}\}/,
  );
  // Later, the push to `main` finds the browser markers of the queue.
  assert.equal(
    job(workflow, "browser").match(
      /if: \$\{\{ github\.event_name != 'push' && needs\.plan\.outputs\.(browser|live-start)-passed != 'true' \}\}/g,
    )?.length,
    4,
  );
  const queue = readFileSync(
    new URL("../.github/workflows/merge-queue.yml", import.meta.url),
    "utf8",
  );
  assert.match(
    queue,
    /\non:\n  merge_group:\n    types: \[checks_requested\]\n\npermissions: \{\}\n/,
  );
  // A name is the name of the required check, and a skipped job passes it.
  // `CI passed` must run, so it must never be here.
  const names = [...queue.matchAll(/^    name: (.+)$/gm)].map(
    ([, name]) => name,
  );
  assert.deepEqual(names, [
    "PR intent",
    "Agent review",
    "Template-owned files",
  ]);
  assert.equal(
    queue.match(/^    if: \$\{\{ github\.event_name != 'merge_group' \}\}$/gm)
      ?.length,
    names.length,
  );
  const ruleset = readFileSync(
    new URL("../docs/agents/agent-review.md", import.meta.url),
    "utf8",
  );
  assert.deepEqual(
    [...ruleset.matchAll(/"context": "([^"]+)"/g)]
      .map(([, name]) => name)
      .toSorted(),
    [...names, "CI passed"].toSorted(),
  );
});

test("required aggregation never accepts missing evidence or an unintended skip on ready PRs", () => {
  const block = job(workflow, "passed");
  assert.match(
    block,
    /needs: \[plan, checks, scripts, tests, browser, performance\]/,
  );
  assert.match(
    block,
    /if: \$\{\{ always\(\) && .*github\.event\.label\.name == 'remote-babysit'.*contains\(github\.event\.pull_request\.labels\.\*\.name, 'remote-babysit'\)\) \}\}/,
  );
  assert.ok(block.includes("needs.plan.result != 'success'"));
  assert.ok(
    block.includes(
      "!(needs.checks.result == 'success' || (needs.checks.result == 'skipped' && needs.plan.outputs.draft-passed == 'true'))",
    ),
  );
  assert.match(block, /contains\(needs\.\*\.result, 'cancelled'\)/);
  assert.ok(
    block.includes(
      "!(needs.scripts.result == 'success' || (needs.scripts.result == 'skipped' && needs.plan.outputs.scripts-passed == 'true'))",
    ),
  );
  assert.ok(
    block.includes(
      "!(needs.tests.result == 'success' || (needs.tests.result == 'skipped' && needs.plan.outputs.passed == 'true' && needs.plan.outputs.unit-passed == 'true'))",
    ),
  );
  assert.ok(
    block.includes(
      "!(needs.browser.result == 'success' || (needs.browser.result == 'skipped' && needs.plan.outputs.browser-passed == 'true' && needs.plan.outputs.live-start-passed == 'true'))",
    ),
  );
  assert.ok(
    block.includes(
      "!(needs.performance.result == 'success' || (needs.performance.result == 'skipped' && (github.event_name != 'pull_request' || needs.plan.outputs.draft-passed == 'true')))",
    ),
  );
  assert.match(block, /exit 1/);
  assert.doesNotMatch(workflow, /test:merge|coverage:\n|test-results-/);
  assert.match(job(workflow, "browser"), /pnpm run test:browser --forbid-only/);
  assert.match(
    job(workflow, "checks"),
    /name: Run checks on \$\{\{ github\.sha \}\}/,
  );
  assert.match(job(workflow, "checks"), /pnpm run ci:checks:fast/);
  assert.match(job(workflow, "scripts"), /shard: \[1, 2, 3\]/);
  assert.match(
    job(workflow, "scripts"),
    /pnpm run check:scripts -- --shard=\$\{\{ matrix\.shard \}\}\/3/,
  );
  assert.match(job(workflow, "tests"), /'\[1\]' \|\| '\[1,2,3\]'/);
  // Keep SKIP_INSTALL_SIMPLE_GIT_HOOKS scoped to install steps, never GITHUB_ENV.
  assert.doesNotMatch(workflow, /SKIP_INSTALL_SIMPLE_GIT_HOOKS.*GITHUB_ENV/);
  assert.equal(
    workflow.match(
      /SKIP_INSTALL_SIMPLE_GIT_HOOKS: "1"\n +run: pnpm install --frozen-lockfile/g,
    )?.length,
    5,
  );
});

test("focused historical and mutation proof has a secret-free remote invocation path", () => {
  const proof = readFileSync(
    new URL("../.github/workflows/e2e-proof.yml", import.meta.url),
    "utf8",
  );
  assert.match(proof, /workflow_dispatch:/);
  for (const input of [
    "base",
    "scenario",
    "assertion_line",
    "find",
    "replace",
  ]) {
    assert.match(
      proof,
      new RegExp(`      ${input}:\\n[\\s\\S]*?required: true`),
    );
  }
  assert.match(proof, /vars\.CI_RUNNER \|\| 'ubuntu-latest'/);
  assert.match(proof, /ref: \$\{\{ github.sha \}\}/);
  assert.match(proof, /persist-credentials: false/);
  assert.match(
    proof,
    /pnpm run test:e2e:proof --base "\$PROOF_BASE" --scenario "\$PROOF_SCENARIO" --assertion-line "\$PROOF_LINE"/,
  );
  assert.match(
    proof,
    /pnpm run test:e2e:mutate "\$PROOF_SCENARIO" --find "\$MUTATION_FIND" --replace "\$MUTATION_REPLACE"/,
  );
  assert.doesNotMatch(
    proof,
    /pull_request_target|secrets\.|\w+: write|run:.*\$\{\{ inputs\./,
  );
  assert.match(proof, /trap .*kill -TERM/);
  assert.match(proof, /retention-days: 7/);
  assert.match(proof, /if-no-files-found: error/);
  assert.match(proof, /rm -rf -- "\$E2E_TMPDIR"/);
});

test("E2E temporary paths use runner variables only after a runner starts", () => {
  const proof = readFileSync(
    new URL("../.github/workflows/e2e-proof.yml", import.meta.url),
    "utf8",
  );
  for (const source of [blackBoxWorkflow, proof]) {
    assert.doesNotMatch(source, /E2E_TMPDIR:.*\$\{\{\s*runner\./);
    assert.match(source, /E2E_TMPDIR="\$RUNNER_TEMP\/e2e-/);
    assert.match(
      source,
      /printf 'E2E_TMPDIR=%s\\n' "\$E2E_TMPDIR" >> "\$GITHUB_ENV"/,
    );
  }
});

// The step runs with a fake `gh` that applies the step's jq expressions to
// stored answers with the real jq, as gh does. A missing answer fails the
// call, as an error of GitHub does.
test("the plan blocks a browser cache skip if the newest browser result of the head failed or could not be read", (t) => {
  assert.match(
    findMarkersAction,
    /run: bash scripts\/ci-browser-skip-blocked\.sh/,
  );
  const scriptPath = new URL("./ci-browser-skip-blocked.sh", import.meta.url);
  const dir = mkdtempSync(path.join(os.tmpdir(), "browser-lookup-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    path.join(dir, "gh"),
    `#!/bin/sh
case "$2" in
  *"/workflows/ci.yml/runs?"*) file="$ANSWERS/runs.json";;
  *"/jobs?"*) file="$ANSWERS/jobs-$(printf "%s" "$2" | sed -n "s|.*/runs/\\([0-9]*\\)/jobs.*|\\1|p").json";;
esac
[ -f "$file" ] || exit 1
jq -r "$4" "$file"
`,
  );
  chmodSync(path.join(dir, "gh"), 0o755);
  const head = "a".repeat(40);
  const name = `Browser tests and live start (${head})`;
  const lookup = (answers: Record<string, unknown>) => {
    const answerDir = mkdtempSync(path.join(dir, "answers-"));
    for (const [file, value] of Object.entries(answers)) {
      writeFileSync(path.join(answerDir, file), JSON.stringify(value));
    }
    const output = path.join(answerDir, "output");
    writeFileSync(output, "");
    const result = spawnSync("bash", [scriptPath.pathname], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${dir}${path.delimiter}${process.env.PATH}`,
        ANSWERS: answerDir,
        GITHUB_REPOSITORY: "acme/app",
        GITHUB_RUN_ID: "14",
        GITHUB_OUTPUT: output,
        HEAD_SHA: head,
        JOB: name,
      },
    });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, "utf8").trim();
  };
  const runs = { workflow_runs: [{ id: 14 }, { id: 12 }, { id: 11 }] };
  const jobs = (conclusion: string | null, jobName = name) => ({
    jobs: [{ name: jobName, conclusion }],
  });

  // The run of this event and a run that skipped the job do not decide.
  assert.equal(
    lookup({
      "runs.json": runs,
      "jobs-14.json": jobs("failure"),
      "jobs-12.json": jobs("skipped"),
      "jobs-11.json": jobs("success"),
    }),
    "blocked=false",
  );
  // A newer failure, such as a failed manual re-run, blocks the cache skip.
  assert.equal(
    lookup({
      "runs.json": runs,
      "jobs-12.json": jobs("failure"),
      "jobs-11.json": jobs("success"),
    }),
    "blocked=true",
  );
  // A job that still runs does not block an earlier pass.
  assert.equal(
    lookup({
      "runs.json": runs,
      "jobs-12.json": jobs(null),
      "jobs-11.json": jobs("success"),
    }),
    "blocked=false",
  );
  // A new head with no prior non-skipped browser run allows an input-hash skip.
  assert.equal(
    lookup({
      "runs.json": { workflow_runs: [{ id: 14 }] },
    }),
    "blocked=false",
  );
  // A failed API lookup fails closed and blocks the skip.
  assert.equal(
    lookup({ "runs.json": runs, "jobs-11.json": jobs("success") }),
    "blocked=true",
  );
  assert.equal(lookup({}), "blocked=true");
});

test("local CI check helpers match the shared ci-inputs module", () => {
  assert.equal(needsAppTests(["client/src/features/demo/ui/page.tsx"]), false);
  assert.equal(
    needsBrowserTests(["client/src/features/demo/ui/page.tsx"]),
    true,
  );
  assert.equal(needsLiveStart(["client/src/features/demo/ui/page.tsx"]), false);
  assert.equal(
    needsScriptTests(["client/src/features/demo/ui/page.tsx"]),
    false,
  );

  assert.equal(needsAppTests(["docs/agents/ci.md"]), false);
  assert.equal(needsBrowserTests(["docs/agents/ci.md"]), false);
  assert.equal(needsLiveStart(["docs/agents/ci.md"]), false);
  assert.equal(needsScriptTests(["docs/agents/ci.md"]), true);
});

test("local CI commands leave hosted-only jobs to CI", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "local-ci-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const all = [
    ["run", "ci:checks"],
    ["run", "test:app"],
    ["run", "test:browser", "--forbid-only"],
    ["run", "test:live-start"],
  ];
  assert.deepEqual(
    localCiCommands({ root: dir, changedFiles: undefined }),
    all,
  );
  mkdirSync(path.join(dir, "scripts"));
  writeFileSync(
    path.join(dir, "scripts/ci-inputs.project.json"),
    JSON.stringify({ hostedOnly: ["appTests", "liveStart"] }),
  );
  assert.deepEqual(localCiCommands({ root: dir, changedFiles: undefined }), [
    ["run", "ci:checks"],
    ["run", "test:browser", "--forbid-only"],
  ]);
});
