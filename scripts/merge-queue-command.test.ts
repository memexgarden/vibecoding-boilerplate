import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import test, { type TestContext } from "node:test";
import { git, repository, repoRoot } from "./agent-review-fixtures.ts";
import { localPassBody, pullTextHash } from "./agent-review-local-pass.ts";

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
    "pr-intent.ts",
    "regression-test.ts",
    "ci-inputs.ts",
    "check-app-test-inputs.ts",
    "incremental-tests.ts",
    "incremental-test-store.ts",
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
