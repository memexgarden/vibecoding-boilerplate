import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import test, { type TestContext } from "node:test";
import { git, repository, repoRoot } from "./agent-review-fixtures.ts";
import { localPassBody, pullTextHash } from "./agent-review-local-pass.ts";
import { PR_SHIP_PROJECT_FILE } from "./merge-queue.ts";
import {
  copyPullRepository,
  env as gitEnv,
  git as strictGit,
} from "./pr-repository-fixture.ts";

const repo = "acme/project";
const maintainer = "alice";
const text = { title: "Ship feature", body: "## Intent\n\nAdd feature." };

async function queueCommand(context: TestContext) {
  const { directory, base, head } = await repository(context);
  for (const file of [
    "merge-queue.ts",
    "queued-review.ts",
    "pr-remote.ts",
    "pr-ready-checks.ts",
    "pr-ready-state.ts",
    "ci-inputs.ts",
    "check-black-box-coverage.ts",
  ]) {
    cpSync(join(repoRoot, "scripts", file), join(directory, "scripts", file));
  }
  writeFileSync(join(directory, "bin/package.json"), '{"type":"commonjs"}');
  const url = `https://github.com/${repo}.git`;
  git(directory, "remote", "add", "origin", url);
  git(directory, "config", `url.${directory}/.git.insteadOf`, url);
  const branch = git(directory, "branch", "--show-current");

  const pull = {
    ...text,
    number: 42,
    draft: false,
    labels: [],
    html_url: `https://github.com/${repo}/pull/42`,
    user: { login: maintainer },
    head: { sha: head, repo: { full_name: repo } },
    base: { sha: base, ref: "main" },
  };
  const signOff = {
    user: { login: maintainer },
    body: localPassBody({ head, base, text: pullTextHash(text) }),
    created_at: "2026-12-28T14:23:38Z",
    updated_at: "2026-12-28T14:23:38Z",
  };
  const state = (overrides: Record<string, unknown> = {}) => ({
    data: {
      repository: {
        viewerPermission: "WRITE",
        pullRequest: {
          id: "PR_42",
          state: "OPEN",
          isDraft: false,
          headRefOid: head,
          mergeStateStatus: "CLEAN",
          isMergeQueueEnabled: true,
          isInMergeQueue: false,
          autoMergeRequest: null,
          ...overrides,
        },
      },
    },
  });
  const calls = join(directory, "calls.txt");
  const answers = join(directory, "answers.json");
  const queue = (
    comment: object,
    shown = pull,
    sequence: object[] = shown === pull
      ? [state(), { data: {} }, state({ isInMergeQueue: true })]
      : [state(), state({ isInMergeQueue: true })],
    closed?: object[],
    /** The answers to each search for the open pull request. */
    open: object[][] = [closed ? [] : [pull]],
  ) => {
    writeFileSync(calls, "");
    writeFileSync(
      answers,
      JSON.stringify({
        [`GET repos/${repo}/pulls?head=acme:${branch}&state=open`]: {
          sequence: open,
        },
        [`GET repos/${repo}/pulls?head=acme:${branch}&state=closed`]:
          closed ?? [],
        [`GET repos/${repo}/pulls/42`]: shown,
        [`GET repos/${repo}/actions/variables/TEMPLATE_MAINTAINERS`]: {
          value: `${maintainer},bob`,
        },
        [`GET repos/${repo}/issues/42/comments?per_page=100`]: [comment],
        [`GET repos/${repo}/compare/${base}...${head}?per_page=1`]: {
          merge_base_commit: { sha: base },
        },
        [`GET repos/${repo}/compare/${base}...${base}?per_page=1`]: {
          merge_base_commit: { sha: base },
        },
        "POST graphql": { sequence },
      }),
    );
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ["scripts/merge-queue.ts"],
      {
        cwd: directory,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: [join(directory, "bin"), process.env.PATH].join(delimiter),
          FAKE_CALLS: calls,
          FAKE_GH_ANSWERS: answers,
          PR_QUEUE_POLL_MS: "0",
          PR_QUEUE_ATTEMPTS: "4",
        },
      },
    );
    const mutations = readFileSync(calls, "utf8")
      .split("\n")
      .filter((line) => line.includes("mutation("));
    return { status, mutations, output: stdout + stderr };
  };
  return { directory, base, head, pull, signOff, state, queue };
}

test("pr:queue sends no request without a sign-off that counts, and queues with one", async (context) => {
  const { base, head, pull, signOff, state, queue } =
    await queueCommand(context);
  for (const comment of [
    { ...signOff, updated_at: "2026-12-28T14:30:00Z" },
    { ...signOff, user: { login: "contributor" } },
    { ...signOff, body: signOff.body.replaceAll(head, base) },
  ]) {
    const refused = queue(comment);
    assert.equal(refused.status, 1, refused.output);
    assert.match(refused.output, /NOT IN THE MERGE QUEUE/);
    assert.match(refused.output, /No maintainer sign-off counts/);
    assert.deepEqual(refused.mutations, []);
  }
  // REST still shows the previous commit, which has a sign-off that counts.
  const behind = queue(
    {
      ...signOff,
      body: localPassBody({ head: base, base, text: pullTextHash(text) }),
    },
    { ...pull, head: { ...pull.head, sha: base } },
  );
  assert.equal(behind.status, 0, behind.output);
  assert.deepEqual(behind.mutations, []);

  // Works explicitly even with no project setting file.
  const queued = queue(signOff);
  assert.equal(queued.status, 0, queued.output);
  assert.equal(queued.mutations.length, 1);
  assert.match(queued.mutations[0]!, /enqueuePullRequest/);
  assert.ok(queued.mutations[0]!.includes(head));

  // Waiting for required checks exits 3 after requesting merge.
  const waiting = queue(signOff, pull, [
    state({ mergeStateStatus: "BLOCKED" }),
    { data: {} },
    state({
      mergeStateStatus: "BLOCKED",
      autoMergeRequest: { enabledBy: { __typename: "User" } },
    }),
  ]);
  assert.equal(waiting.status, 3, waiting.output);
  assert.match(waiting.output, /NOT YET IN THE MERGE QUEUE/);
  assert.equal(waiting.mutations.length, 1);
  assert.match(waiting.mutations[0]!, /enablePullRequestAutoMerge/);

  const noQueue = queue(signOff, pull, [state({ isMergeQueueEnabled: false })]);
  assert.equal(noQueue.status, 0, noQueue.output);
  assert.match(noQueue.output, /no merge queue/);
  assert.deepEqual(noQueue.mutations, []);

  for (const [merged_at, status] of [
    ["2026-12-28T15:00:00Z", 0],
    [null, 1],
  ] as const) {
    const closed = queue(signOff, pull, [], [{ ...pull, merged_at }]);
    assert.equal(closed.status, status, closed.output);
    assert.deepEqual(closed.mutations, []);
  }
});

function setupShipWithQueue(
  t: TestContext,
  settings?: { mergeQueue: boolean },
) {
  const { dir, root } = copyPullRepository(
    t,
    "git@github.com:acme/project.git",
  );
  for (const file of [
    "agent-review.ts",
    "agent-review-plan.ts",
    "agent-review-rules.ts",
    "agent-review-findings.ts",
    "agent-review-models.ts",
    "agent-review-verdict.ts",
    "agent-review-access.ts",
    "agent-review-followup.ts",
    "agent-review-generated.ts",
    "agent-review-guard.ts",
    "agent-review-judge.ts",
    "agent-review-lines.ts",
    "agent-review-maintainer.ts",
    "agent-review-master.ts",
    "agent-review-prompt.ts",
    "agent-review-pull.ts",
    "agent-review-script-findings.ts",
    "agent-review-share.ts",
    "agent-review-summary.ts",
    "agent-review-template.ts",
    "agent-review-view.ts",
  ]) {
    cpSync(join(repoRoot, "scripts", file), join(root, "scripts", file));
  }
  mkdirSync(join(root, ".agents/review"), { recursive: true });
  cpSync(
    join(repoRoot, ".agents/review/prompt.md"),
    join(root, ".agents/review/prompt.md"),
  );
  if (settings !== undefined) {
    writeFileSync(
      join(root, PR_SHIP_PROJECT_FILE),
      JSON.stringify(settings) + "\n",
    );
  }
  strictGit(root, "add", ".");
  strictGit(root, "commit", "-m", "Setup queue ship test");

  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "package.json"), '{"type":"commonjs"}');
  const calls = join(dir, "calls.txt");
  const answers = join(dir, "answers.json");

  writeFileSync(
    join(bin, "pnpm"),
    `#!/bin/sh
if [ "$*" = "run review:local" ] && [ -n "$AGENT_REVIEW_RESULT" ]; then
  printf '{"head":"%s","base":"%s","pull":42,"text":%s}' "$(git rev-parse HEAD)" "$(git merge-base HEAD origin/main)" '${JSON.stringify(pullTextHash(text))}' > "$AGENT_REVIEW_RESULT"
fi
exit 0
`,
  );
  chmodSync(join(bin, "pnpm"), 0o755);

  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
let call;
let input = "";
if (args[0] === "pr" && args[1] === "ready") {
  call = "pr ready " + args[2];
} else if (args.includes("--method")) {
  const at = args.indexOf("--method");
  call = args[at + 1] + " " + args[at + 2];
  if (args.includes("--input")) {
    input = fs.readFileSync(0, "utf8");
  }
} else {
  call = "GET " + args[args.length - 1];
}
fs.appendFileSync(process.env.FAKE_CALLS, JSON.stringify({ call, input }) + "\\n");
const [commitAt, commitTo] = JSON.parse(process.env.FAKE_COMMIT);
if (call === commitAt) {
  const { execFileSync } = require("node:child_process");
  const git = (...rest) => execFileSync("git", rest, { encoding: "utf8" }).trim();
  const other = git("-c", "user.name=Other", "-c", "user.email=other@example.com", "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "Other");
  if (commitTo === "local") {
    git("reset", "--soft", other);
  } else {
    git("push", "--no-verify", "origin", other + ":refs/heads/" + git("branch", "--show-current"));
  }
}
const table = JSON.parse(fs.readFileSync(process.env.FAKE_GH_ANSWERS, "utf8"));
let answer = table[call];
if (answer?.sequence) {
  const lines = fs.readFileSync(process.env.FAKE_CALLS, "utf8").split("\\n").filter(Boolean);
  const earlier = lines.filter((line) => JSON.parse(line).call === call).length - 1;
  answer = answer.sequence[Math.min(earlier, answer.sequence.length - 1)];
}
if (answer?.fail) {
  console.error(answer.fail);
  process.exit(1);
}
if (call.startsWith("GET ")) {
  if (answer === undefined) {
    console.error("No answer for " + call);
    process.exit(1);
  }
  process.stdout.write(JSON.stringify(args.includes("--paginate") ? [answer] : answer));
} else if (answer !== undefined) {
  process.stdout.write(JSON.stringify(answer));
}
`,
  );
  chmodSync(join(bin, "gh"), 0o755);

  const head = git(root, "rev-parse", "HEAD");
  const base = git(root, "merge-base", "HEAD", "origin/main");
  const pull = (draft: boolean) => ({
    ...text,
    number: 42,
    draft,
    labels: [],
    html_url: `https://github.com/${repo}/pull/42`,
    user: { login: maintainer },
    head: { sha: head, repo: { full_name: repo } },
    base: { sha: base, ref: "main" },
  });
  const signOff = {
    user: { login: maintainer },
    body: localPassBody({ head, base, text: pullTextHash(text) }),
    created_at: "2026-12-28T14:23:38Z",
    updated_at: "2026-12-28T14:23:38Z",
  };
  const queueState = (overrides: Record<string, unknown> = {}) => ({
    data: {
      repository: {
        viewerPermission: "WRITE",
        pullRequest: {
          id: "PR_42",
          state: "OPEN",
          isDraft: false,
          headRefOid: head,
          mergeStateStatus: "CLEAN",
          isMergeQueueEnabled: true,
          isInMergeQueue: false,
          autoMergeRequest: null,
          ...overrides,
        },
      },
    },
  });

  const runShip = (
    step: "ship-all" | "push-all" | "ship-all --remote",
    {
      draft = step !== "push-all",
      labels = step === "ship-all --remote" ? [{ name: "remote-babysit" }] : [],
      draftCiStatus = "completed",
      graphqlSequence = [
        queueState(),
        { data: {} },
        queueState({ isInMergeQueue: true }),
      ],
      commit = ["", "local"],
    }: {
      draft?: boolean;
      labels?: { name: string }[];
      draftCiStatus?: string;
      graphqlSequence?: object[];
      /** The call to GitHub during which another commit arrives, and where. */
      commit?: [call: string, to: "local" | "origin"];
    } = {},
  ) => {
    writeFileSync(calls, "");
    const open = { ...pull(draft), labels };
    writeFileSync(
      answers,
      JSON.stringify({
        [`GET repos/${repo}/pulls?head=acme:feature%2Ftrial&state=open`]: [
          open,
        ],
        [`GET repos/${repo}/issues?state=open&labels=black-box-failure&per_page=10`]:
          [],
        [`GET repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&head_sha=${head}&per_page=100`]:
          {
            workflow_runs: [
              {
                id: 11,
                head_sha: head,
                run_number: 1,
                pull_requests: [{ number: 42 }],
                html_url: `https://github.com/${repo}/actions/runs/11`,
                display_title: "Draft CI",
              },
            ],
          },
        [`GET repos/${repo}/actions/runs/11/jobs?filter=latest&per_page=100`]: {
          jobs: [
            {
              name: "CI passed",
              status: draftCiStatus,
              conclusion: draftCiStatus === "completed" ? "success" : null,
            },
          ],
        },
        [`POST repos/${repo}/issues/42/comments`]: {},
        "pr ready 42": {},
        [`GET repos/${repo}/pulls/42`]: pull(false),
        [`GET repos/${repo}/actions/variables/TEMPLATE_MAINTAINERS`]: {
          value: maintainer,
        },
        [`GET repos/${repo}/issues/42/comments?per_page=100`]: [signOff],
        [`GET repos/${repo}/compare/${base}...${head}?per_page=1`]: {
          merge_base_commit: { sha: base },
        },
        "POST graphql": { sequence: graphqlSequence },
      }),
    );
    const res = spawnSync(
      process.execPath,
      ["scripts/pr-ready.ts", ...step.split(" ")],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          ...gitEnv,
          PATH: [bin, gitEnv.PATH].join(delimiter),
          FAKE_CALLS: calls,
          FAKE_GH_ANSWERS: answers,
          FAKE_COMMIT: JSON.stringify(commit),
          PR_QUEUE_POLL_MS: "0",
          PR_QUEUE_ATTEMPTS: "4",
        },
      },
    );
    const log = readFileSync(calls, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { call: string; input: string });
    return { status: res.status, log, output: res.stdout + res.stderr };
  };

  return { runShip, queueState, root, head };
}

test("pr:ship and pr:push do not queue by default when project setting is absent", (t) => {
  const { runShip } = setupShipWithQueue(t);
  const shipped = runShip("ship-all");
  assert.equal(shipped.status, 0, shipped.output);
  assert.ok(!shipped.log.some((entry) => entry.call === "POST graphql"));

  const pushed = runShip("push-all", { draft: false });
  assert.equal(pushed.status, 0, pushed.output);
  assert.ok(!pushed.log.some((entry) => entry.call === "POST graphql"));
});

test("pr:ship and pr:push enter the merge queue when enabled in scripts/pr-ship.project.json", (t) => {
  const { runShip, queueState } = setupShipWithQueue(t, { mergeQueue: true });
  const shipped = runShip("ship-all");
  assert.equal(shipped.status, 0, shipped.output);
  assert.match(shipped.output, /is in the merge queue/);
  const readyIndex = shipped.log.findIndex((e) => e.call === "pr ready 42");
  const enqueueIndex = shipped.log.findIndex((e) =>
    e.input.includes("enqueuePullRequest"),
  );
  assert.ok(readyIndex >= 0 && enqueueIndex > readyIndex);

  const pushed = runShip("push-all", { draft: false });
  assert.equal(pushed.status, 0, pushed.output);
  assert.match(pushed.output, /is in the merge queue/);
  assert.ok(pushed.log.some((e) => e.input.includes("enqueuePullRequest")));

  const waiting = runShip("push-all", {
    draft: false,
    graphqlSequence: [
      queueState({ mergeStateStatus: "BLOCKED" }),
      { data: {} },
      queueState({
        mergeStateStatus: "BLOCKED",
        autoMergeRequest: { enabledBy: { __typename: "User" } },
      }),
    ],
  });
  assert.equal(waiting.status, 3, waiting.output);
  assert.match(waiting.output, /NOT YET IN THE MERGE QUEUE/);

  const noQueue = runShip("push-all", {
    draft: false,
    graphqlSequence: [queueState({ isMergeQueueEnabled: false })],
  });
  assert.equal(noQueue.status, 0, noQueue.output);
  assert.match(noQueue.output, /no merge queue/);
  assert.ok(!noQueue.log.some((e) => e.input.includes("mutation(")));

  const failed = runShip("push-all", {
    draft: false,
    graphqlSequence: [queueState({ mergeStateStatus: "DIRTY" })],
  });
  assert.equal(failed.status, 1, failed.output);
  assert.match(failed.output, /NOT IN THE MERGE QUEUE/);

  const remotePending = runShip("ship-all --remote", {
    draftCiStatus: "in_progress",
  });
  assert.equal(remotePending.status, 2, remotePending.output);
  assert.ok(!remotePending.log.some((e) => e.call === "POST graphql"));

  const remoteShipped = runShip("ship-all --remote");
  assert.equal(remoteShipped.status, 0, remoteShipped.output);
  assert.match(remoteShipped.output, /is in the merge queue/);
  const remoteReady = remoteShipped.log.findIndex(
    (e) => e.call === "pr ready 42",
  );
  const remoteEnqueue = remoteShipped.log.findIndex((e) =>
    e.input.includes("enqueuePullRequest"),
  );
  assert.ok(remoteReady >= 0 && remoteEnqueue > remoteReady);
});

test("a commit that arrives on origin after the shipping is not queued", (t) => {
  const { runShip, queueState, head } = setupShipWithQueue(t, {
    mergeQueue: true,
  });
  const other = "e".repeat(40);
  const shipped = runShip("ship-all", {
    commit: ["pr ready 42", "origin"],
    graphqlSequence: [queueState({ headRefOid: other })],
  });
  assert.equal(shipped.status, 1, shipped.output);
  assert.ok(shipped.log.some((e) => e.call === "pr ready 42"));
  assert.ok(
    shipped.output.includes(
      `GitHub shows ${other}, not the pushed commit ${head}`,
    ),
    shipped.output,
  );
  assert.ok(!shipped.log.some((e) => e.input.includes("mutation(")));
});

for (const step of ["ship-all", "ship-all --remote"] as const) {
  test(`${step} queues the checked commit when a local commit arrives during the sign-off`, (t) => {
    const { runShip, root, head } = setupShipWithQueue(t, {
      mergeQueue: true,
    });
    const shipped = runShip(step, {
      commit: [`POST repos/${repo}/issues/42/comments`, "local"],
    });
    assert.equal(shipped.status, 0, shipped.output);
    assert.notEqual(git(root, "rev-parse", "HEAD"), head);
    const enqueued = shipped.log.filter((e) =>
      e.input.includes("enqueuePullRequest"),
    );
    assert.equal(enqueued.length, 1);
    assert.ok(enqueued[0]!.input.includes(head));
  });
}

test("pr:queue succeeds when the pull request merges after its first lookup", async (context) => {
  const { signOff, pull, state, queue } = await queueCommand(context);
  const merged = queue(signOff, pull, [state({ state: "MERGED" })], undefined, [
    [pull],
    [],
  ]);
  assert.equal(merged.status, 0, merged.output);
  assert.match(merged.output, /is merged/);
  assert.deepEqual(merged.mutations, []);
});
