import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import {
  localPassBody,
  pullTextHash,
  type LocalReviewResult,
} from "./agent-review-local-pass.ts";
import {
  blackBoxCoverageLine,
  HOSTED_ONLY_REASON,
  readSavedRecord,
  runLocalCiCheck,
  waitForDraftPush,
  warnOpenBlackBoxFailure,
  writeSavedRecord,
  type CheckRecord,
  type PassedHeads,
  type PassedInputs,
  type ReviewResult,
} from "./pr-ready-checks.ts";
import {
  github,
  repository,
  pullsRoute,
  openPull,
  publishedPull,
  remoteShip,
  mode,
  type Pull,
} from "./pr-remote.ts";
import { fail, git } from "./template-files.ts";

const root = process.cwd();
const command = (...args: string[]) => git({ root, args });

interface Job {
  name: string;
  status: string;
  conclusion: string | null;
  head_sha?: string;
}

const clean = () => {
  if (command("status", "--porcelain").stdout) {
    fail("Commit the changes first. The working tree is not clean.");
  }
};
const head = () => command("rev-parse", "HEAD").stdout;
const containsMain = () =>
  git({
    root,
    args: ["merge-base", "--is-ancestor", "origin/main", "HEAD"],
    allowFailure: true,
  }).status === 0;
const resolveMessage =
  "Resolve the files, run git add on them, then git commit --no-edit. Run the merge step again.";
const recordFile = () =>
  command("rev-parse", "--git-path", "pr-ready.json").stdout;
function recordOfHead(): CheckRecord | undefined {
  const value = readSavedRecord(recordFile());
  return value?.head === head() ? value : undefined;
}
function record<Name extends keyof CheckRecord["checks"]>(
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
function run(args: string[]) {
  const result = spawnSync("pnpm", args, { stdio: "inherit" });
  if (result.error || result.status !== 0) {
    fail(`pnpm ${args.join(" ")} failed.`);
  }
}
function merge() {
  const branch = command("branch", "--show-current").stdout;
  if (!branch || branch === "main") {
    fail("Use a feature branch. HEAD must not be detached or on main.");
  }
  if (
    git({
      root,
      args: ["rev-parse", "-q", "--verify", "MERGE_HEAD"],
      allowFailure: true,
    }).status === 0
  ) {
    fail(resolveMessage);
  }
  clean();
  command("fetch", "origin", "main");
  if (containsMain()) {
    console.log("The branch has origin/main already.");
    return;
  }
  const result = git({
    root,
    args: ["merge", "--no-edit", "origin/main"],
    allowFailure: true,
  });
  if (result.status !== 0) {
    fail(
      `${result.stderr}\n${command("diff", "--name-only", "--diff-filter=U").stdout}\n${resolveMessage}`,
    );
  }
  console.log(result.stdout);
}
function check() {
  clean();
  const saved = readSavedRecord(recordFile());
  // An explicit rerun on a HEAD that already passed re-verifies against
  // origin/main; a new commit or retry after failure reuses earlier passes.
  const reuse = saved && (saved.head !== head() || !saved.checks.check);
  const reusable: PassedInputs = reuse ? { ...saved.passedInputs } : {};
  const reusableHeads: PassedHeads = reuse ? { ...saved.passedHeads } : {};
  record("check", null, reusable, reusableHeads);
  const result = runLocalCiCheck({
    root,
    head: head(),
    reusable,
    reusableHeads,
    runPnpm: run,
    onProgress: (passedInputs, passedHeads) =>
      record("check", null, passedInputs, passedHeads),
  });
  record(
    "check",
    {
      status: "passed",
      commands: result.commands,
      ...(result.skipped.length > 0 && { skipped: result.skipped }),
      ...(result.hostedOnly.length > 0 && { hostedOnly: result.hostedOnly }),
    },
    result.passedInputs,
    result.passedHeads,
  );
}
function evidence() {
  clean();
  record("evidence", null);
  const sourceHead = head();
  const { owner, name } = repository();
  const repo = `repos/${owner}/${name}`;
  const branch = encodeURIComponent(command("branch", "--show-current").stdout);
  const pull = publishedPull();
  if (pull.head.sha !== sourceHead) {
    fail(
      `Remote browser evidence stale: publish HEAD ${sourceHead} on the ready pull request first.`,
    );
  }
  const { workflow_runs: runs } = github<{
    workflow_runs: {
      id: number;
      run_number: number;
      display_title: string;
      html_url: string;
      pull_requests: { number: number }[];
    }[];
  }>(
    `${repo}/actions/workflows/ci.yml/runs?event=pull_request&branch=${branch}&per_page=100`,
  );
  // A run can skip the browser job via an earlier pass of the same head or
  // via input-hash cache markers verified by `CI passed`. Walk newest runs
  // first so a newer failed run can never borrow an earlier pass.
  const pullRuns = runs
    .filter(
      (entry) =>
        entry.display_title !== "Ignored label" &&
        entry.pull_requests.some((pr) => pr.number === pull.number),
    )
    .toSorted((left, right) => right.run_number - left.run_number)
    .slice(0, 10);
  const newest = pullRuns[0];
  if (!newest) {
    fail(
      `Remote browser evidence pending for ${sourceHead}: no PR CI run exists yet.`,
    );
  }
  const label = "Browser tests and live start";
  const expected = `${label} (${sourceHead})`;
  let chosen:
    | { run: typeof newest; job: Job; ciPassed: boolean; ciPending: boolean }
    | undefined;
  let stale = false;
  for (const entry of pullRuns) {
    const { jobs } = github<{ jobs: Job[] }>(
      `${repo}/actions/runs/${entry.id}/jobs?filter=latest&per_page=100`,
    );
    // GitHub does not resolve the expression in the name of a skipped job,
    // so a skip of this head is known by its head_sha.
    const found = jobs.find(
      (item) =>
        item.name === expected ||
        (item.conclusion === "skipped" &&
          item.head_sha === sourceHead &&
          item.name.startsWith(`${label} (`)),
    );
    const aggregate = jobs.find((item) => item.name === "CI passed");
    const ciPassed =
      aggregate?.status === "completed" && aggregate.conclusion === "success";
    const ciPending =
      (aggregate !== undefined && aggregate.status !== "completed") ||
      jobs.some((item) => item.status !== "completed");
    stale ||=
      entry === newest &&
      jobs.some((item) => item.name.startsWith(`${label} (`));
    // A run with no job for the head yet is pending, and an older pass does
    // not replace it.
    if (!found) {
      break;
    }
    if (!chosen || found.conclusion !== "skipped") {
      chosen = { run: entry, job: found, ciPassed, ciPending };
    }
    if (found.conclusion !== "skipped") {
      break;
    }
  }
  if (!chosen) {
    fail(
      `Remote browser evidence ${stale ? "stale" : "pending"}: ${expected} is missing. ${newest.html_url}`,
    );
  }
  const { run: latest, job, ciPassed, ciPending } = chosen;
  if (
    job.status !== "completed" ||
    (job.conclusion === "skipped" && ciPending)
  ) {
    fail(
      `Remote browser evidence pending: ${expected} is ${job.status === "completed" ? "waiting on CI passed" : job.status}. ${latest.html_url}`,
    );
  }
  // A skipped browser job counts as evidence only when `CI passed` succeeded
  // on that same run, proving the input-hash cache markers matched.
  if (
    job.conclusion !== "success" &&
    !(job.conclusion === "skipped" && ciPassed)
  ) {
    fail(
      `Remote browser evidence failed or blocked: ${expected} is ${job.conclusion}. ${latest.html_url}`,
    );
  }
  clean();
  if (head() !== sourceHead || publishedPull().head.sha !== sourceHead) {
    fail(
      "Remote browser evidence stale: the local or published head changed during verification.",
    );
  }
  record("evidence", {
    status: "passed",
    sourceHead,
    runId: latest.id,
    runUrl: latest.html_url,
  });
  console.log(
    `Remote browser evidence passed for source HEAD ${sourceHead}: ${latest.html_url}`,
  );
  const coverageWarning = blackBoxCoverageLine(root);
  if (coverageWarning.startsWith("\n- Warning:")) {
    console.warn(coverageWarning.slice(3));
  }
  warnOpenBlackBoxFailure(repo);
}
function localRecord() {
  clean();
  if (!containsMain()) {
    fail("Run the merge step first. The branch does not contain origin/main.");
  }
  const file = command("rev-parse", "--git-path", "pr-ready.json").stdout;
  if (!existsSync(file)) {
    fail("Run check first. No check record exists.");
  }
  const value = JSON.parse(readFileSync(file, "utf8")) as CheckRecord;
  if (value.head !== head()) {
    fail("HEAD changed. Run check again.");
  }
  if (!value.checks.check) {
    fail("Run check first.");
  }
  return value;
}
function reportLocal() {
  const saved = localRecord();
  if (!saved.checks.review) {
    fail("Run the review step first. It has no pass for this commit.");
  }
  const checkLines = saved.checks.check?.commands?.length
    ? [
        ...saved.checks.check.commands.map((cmd) => `- \`${cmd}\`: passed`),
        ...(saved.checks.check.skipped ?? []).map(
          (cmd) => `- \`${cmd}\`: skipped (unchanged inputs)`,
        ),
        ...(saved.checks.check.hostedOnly ?? []).map(
          (cmd) => `- \`${cmd}\`: skipped (${HOSTED_ONLY_REASON})`,
        ),
      ].join("\n")
    : "- local CI checks: passed";
  console.log(
    `Checks at ${head().slice(0, 12)}, after a merge of origin/main (${command("rev-parse", "origin/main").stdout.slice(0, 12)}):\n- \`pnpm run review:local\`: passed\n${checkLines}${blackBoxCoverageLine(root)}\n- Ready to ship with \`pnpm run pr:ship\` (CI runs Checks, Tests, and Browser tests and live start once ready).`,
  );
}
function report() {
  localRecord();
  evidence();
  console.log(
    `Checks and remote browser evidence passed at source HEAD ${head()}.${blackBoxCoverageLine(root)}`,
  );
}
function review() {
  clean();
  record("review", null);
  const sourceHead = head();
  const resultFile = command(
    "rev-parse",
    "--git-path",
    "agent-review-local-result.json",
  ).stdout;
  rmSync(resultFile, { force: true });
  const result = spawnSync("pnpm", ["run", "review:local"], {
    stdio: "inherit",
    env: { ...process.env, AGENT_REVIEW_RESULT: path.resolve(resultFile) },
  });
  if (result.status === 1) {
    fail(
      "The local review has open findings. Fix them, commit, and run the step again.",
    );
  } else if (result.status !== 0) {
    fail(
      "The local review did not finish. Read its output, then run the step again.",
    );
  }
  const local = existsSync(resultFile)
    ? (JSON.parse(readFileSync(resultFile, "utf8")) as LocalReviewResult)
    : undefined;
  record(
    "review",
    local?.head === sourceHead
      ? {
          status: "passed",
          pull: local.pull,
          text: local.text,
          base: local.base,
          ...(local.approved?.length && { approved: local.approved }),
        }
      : { status: "passed" },
  );
}
// `ship-all` and the Swamp workflow `pr-ship` run the review and the check
// again only when no pass of them is for HEAD. A review that passed before the pull request existed, or
// before an edit of its title or description, did not check the description.
function reviewIfNeeded() {
  clean();
  const passed = recordOfHead()?.checks.review;
  const pull = passed?.pull ? openPull() : undefined;
  if (
    pull &&
    pull.number === passed?.pull &&
    pullTextHash(pull) === passed.text
  ) {
    console.log(
      "The local review passed at HEAD, with the same title and description. It does not run again.",
    );
    return;
  }
  review();
}
function checkIfNeeded() {
  clean();
  if (recordOfHead()?.checks.check) {
    console.log("Local CI checks passed at HEAD. They do not run again.");
    return;
  }
  check();
}
function warnings() {
  const { owner, name } = repository();
  const coverageWarning = blackBoxCoverageLine(root);
  if (coverageWarning.startsWith("\n- Warning:")) {
    console.warn(coverageWarning.slice(3));
  }
  warnOpenBlackBoxFailure(`repos/${owner}/${name}`);
}
function ship() {
  clean();
  const branch = command("branch", "--show-current").stdout;
  if (!branch || branch === "main") {
    fail("Use a feature branch. HEAD must not be detached or on main.");
  }
  if (!containsMain()) {
    fail("Run the merge step first. The branch does not contain origin/main.");
  }
  const file = command("rev-parse", "--git-path", "pr-ready.json").stdout;
  if (!existsSync(file)) {
    fail("Run the review and check steps first. No record exists.");
  }
  const value = JSON.parse(readFileSync(file, "utf8")) as CheckRecord;
  if (value.head !== head()) {
    fail("HEAD changed. Run the review and check steps again.");
  }
  for (const name of ["review", "check"] as const) {
    if (!value.checks[name]) {
      fail(`Run the ${name} step first. It has no pass for this commit.`);
    }
  }
  const { owner, name } = repository();
  const pull = publishedPull();
  warnings();
  // Before the push and readiness change, because a ready push starts the
  // agent review at once.
  signOff({ pull, passed: value.checks.review! });
  pushHead(branch);
  if (pull.draft) {
    if (pull.head.sha !== value.head) {
      waitForDraftPush({
        repo: `repos/${owner}/${name}`,
        pullsRoute: pullsRoute(),
        sourceHead: value.head,
      });
    }
    const ready = spawnSync(
      "gh",
      ["pr", "ready", String(pull.number), "--repo", `${owner}/${name}`],
      { stdio: "inherit" },
    );
    if (ready.error || ready.status !== 0) {
      fail("gh could not mark the pull request ready. Run the step again.");
    }
  }
  console.log(pull.html_url);
}
// A full ref, with no -u, so that push.default cannot send the commits to
// another branch.
function pushHead(branch: string) {
  const pushed = spawnSync(
    "git",
    ["push", "origin", `HEAD:refs/heads/${branch}`],
    // The pre-push hook stops a plain push to a ready pull request. This push
    // comes after the sign-off.
    { stdio: "inherit", env: { ...process.env, PR_READY_PUSH: "1" } },
  );
  if (pushed.error || pushed.status !== 0) {
    fail("The push failed. Read its output, then run the step again.");
  }
}
// A push to a pull request that is ready starts the agent review at once, so
// the sign-off comes before the push. CI collects the browser evidence of the
// pushed head, so the push needs none.
function push() {
  clean();
  const branch = command("branch", "--show-current").stdout;
  if (!branch || branch === "main") {
    fail("Use a feature branch. HEAD must not be detached or on main.");
  }
  if (!containsMain()) {
    fail("Run the merge step first. The branch does not contain origin/main.");
  }
  const passed = recordOfHead()?.checks;
  if (!passed?.review || !passed.check) {
    fail("Run the review and the check first. They have no pass for HEAD.");
  }
  const pull = publishedPull();
  if (pull.draft) {
    fail(
      "The pull request is a draft. A draft push starts no agent review, so push it with git push, or ship it with pnpm run pr:ship.",
    );
  }
  if (!signOff({ pull, passed: passed.review })) {
    fail(
      "Run the review step again, so that it checks the current title and description. A push with no sign-off starts the full agent review.",
    );
  }
  pushHead(branch);
  console.log(pull.html_url);
}
// The marker tells the agent review in CI that the review of this head passed
// on this computer. CI trusts it only from a login in TEMPLATE_MAINTAINERS,
// and then runs only the checks of its scripts.
const skip = (reason: string): false => {
  console.log(`No sign-off of the local review: ${reason}`);
  return false;
};
function signOff({
  pull,
  passed,
}: {
  pull: Pull;
  passed: ReviewResult;
}): boolean {
  if (passed.pull !== pull.number || !passed.base || !passed.text) {
    return skip("the review did not check this pull request.");
  }
  if (passed.text !== pullTextHash(pull)) {
    return skip("the title or the description changed after the review.");
  }
  const { owner, name } = repository();
  const posted = spawnSync(
    "gh",
    [
      "api",
      "--method",
      "POST",
      `repos/${owner}/${name}/issues/${pull.number}/comments`,
      "-f",
      `body=${localPassBody({ head: head(), base: passed.base, text: passed.text, ...(passed.approved?.length && { approved: passed.approved }) })}`,
    ],
    { encoding: "utf8" },
  );
  if (posted.error || posted.status !== 0) {
    return skip(
      `gh could not post it, so CI runs the full review. ${posted.error?.message ?? posted.stderr}`,
    );
  }
  console.log(
    "Posted the sign-off of the local review. CI uses it only when your gh login is in TEMPLATE_MAINTAINERS.",
  );
  return true;
}
const steps: Record<string, () => void> = { merge, check, evidence, report };
const others: Record<string, () => void> = {
  browser: evidence,
  "report-local": reportLocal,
  draft: () =>
    [merge, check, review, reportLocal].forEach((runStep) => runStep()),
  review,
  "review-if-needed": reviewIfNeeded,
  "check-if-needed": checkIfNeeded,
  ship,
  push,
  "push-all": () =>
    [merge, checkIfNeeded, reviewIfNeeded, push].forEach((runStep) =>
      runStep(),
    ),
  "ship-all": () =>
    [merge, checkIfNeeded, reviewIfNeeded, ship].forEach((runStep) =>
      runStep(),
    ),
};
const step = process.argv[2] ?? "all";
if (step === "mode") {
  console.log(mode());
} else if (
  process.argv[3] === "--remote" &&
  (step === "ship-all" || step === "push-all")
) {
  merge();
  remoteShip({
    update: step === "push-all",
    reviewIfNeeded,
    review: () => recordOfHead()?.checks.review,
    signOff,
    warnings,
  });
} else if (process.argv[3]) {
  fail("Use --remote only with pr:ship or pr:push.");
} else if (step === "all") {
  Object.values(steps).forEach((runStep) => runStep());
} else if (steps[step] ?? others[step]) {
  (steps[step] ?? others[step])?.();
} else {
  fail(
    "Use mode, draft, report-local, merge, check, check-if-needed, evidence, browser, report, all, review, review-if-needed, push, push-all, ship, or ship-all.",
  );
}
