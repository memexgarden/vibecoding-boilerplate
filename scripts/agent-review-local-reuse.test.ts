import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { OVERRIDE, commitAll, finding, git } from "./agent-review-fixtures.ts";
import {
  WORKFLOW,
  localRepository,
  localReview,
  modelCalls,
  type Review,
  type Setup,
} from "./agent-review-local-fixture.ts";

const overrideFinding = finding({ quote: OVERRIDE });
const CODEX_FAILS = { FAKE_CODEX_MESSAGE: "" };
const REUSED =
  /Claude: reused the result for the same review input \(from (\S+)\)\./;

const called = (review: Review): string[] =>
  modelCalls(review)
    .map((call) => call.call)
    .toSorted();
const stateFile = (repo: Setup) =>
  path.join(repo.directory, ".git/agent-review-local/feature-test.json");
const outputsFile = (repo: Setup) =>
  path.join(
    repo.directory,
    ".git/agent-review-local/model-outputs/feature-test.json",
  );
/** The saved state, without the commit IDs of its repository. */
const stateOf = async (repo: Setup): Promise<string> =>
  (await readFile(stateFile(repo), "utf8"))
    .replaceAll(repo.head, "HEAD")
    .replaceAll(repo.base, "BASE");
const resultOf = (review: Review): string | undefined =>
  review.output.match(/Result of the local review[\s\S]*?open notes.*/)?.[0];

/** Changes a tracked file that `git status` then does not show. */
async function editUnseen(
  repo: Setup,
  file: string,
  edit: (text: string) => string,
): Promise<void> {
  git(repo.directory, "update-index", "--skip-worktree", file);
  const absolute = path.join(repo.directory, file);
  await writeFile(absolute, edit(await readFile(absolute, "utf8")));
}

test("after Codex failed, a rerun with the same input runs only Codex and judges as a run of both models", async (context) => {
  const repo = await localRepository(context);
  const failed = await localReview({
    repo,
    claude: { findings: [overrideFinding] },
    env: CODEX_FAILS,
  });
  assert.equal(failed.status, 2, failed.output);
  assert.deepEqual(called(failed), ["claude", "codex"]);

  const rerun = await localReview({
    repo,
    claude: { findings: [] },
    codex: { findings: [overrideFinding] },
  });
  assert.equal(rerun.status, 1, rerun.output);
  assert.deepEqual(called(rerun), ["codex"]);
  assert.match(rerun.output, REUSED);
  assert.match(rerun.output, /Found by: Claude, Codex/);
  await assert.rejects(readFile(outputsFile(repo)), { code: "ENOENT" });

  const fresh = await localRepository(context);
  const both = await localReview({
    repo: fresh,
    claude: { findings: [overrideFinding] },
    codex: { findings: [overrideFinding] },
  });
  assert.equal(both.status, 1, both.output);
  assert.equal(resultOf(rerun), resultOf(both));
  assert.equal(await stateOf(repo), await stateOf(fresh));
});

test("a reused output never makes a pass while a model fails", async (context) => {
  const repo = await localRepository(context);
  const result = path.join(repo.directory, ".git/result.json");
  const env = { AGENT_REVIEW_RESULT: result };
  const first = await localReview({ repo, env: { ...env, ...CODEX_FAILS } });
  assert.equal(first.status, 2, first.output);

  const again = await localReview({ repo, env: { ...env, ...CODEX_FAILS } });
  assert.equal(again.status, 2, again.output);
  assert.deepEqual(called(again), ["codex"]);
  assert.match(again.output, /Codex failed/);
  await assert.rejects(readFile(result), { code: "ENOENT" });

  const passed = await localReview({ repo, env });
  assert.equal(passed.status, 0, passed.output);
  assert.deepEqual(called(passed), ["codex"]);
  assert.equal(
    passed.output.match(REUSED)?.[1],
    again.output.match(REUSED)?.[1],
  );
  assert.equal(JSON.parse(await readFile(result, "utf8")).head, repo.head);
});

const changes: [
  string,
  (repo: Setup) => Promise<{ body?: string; args?: string[] }>,
][] = [
  [
    "a new commit",
    async (repo) => {
      await writeFile(path.join(repo.directory, "src/more.md"), "# More\n");
      commitAll(repo.directory, "More");
      return {};
    },
  ],
  ["another description", async () => ({ body: "Another description." })],
  ["--full", async () => ({ args: ["--full"] })],
  [
    "another model setting",
    async (repo) => {
      await editUnseen(repo, WORKFLOW, (text) =>
        text.replace(/^( +CLAUDE_EFFORT:).*$/m, "$1 low"),
      );
      return {};
    },
  ],
  [
    "another rules file",
    async (repo) => {
      await editUnseen(
        repo,
        ".agents/review/prompt.md",
        (text) => `${text}\nRead each file twice.\n`,
      );
      return {};
    },
  ],
];
for (const [name, change] of changes) {
  test(`after a failed model, ${name} runs both models again`, async (context) => {
    const repo = await localRepository(context);
    const failed = await localReview({ repo, env: CODEX_FAILS });
    assert.equal(failed.status, 2, failed.output);

    const rerun = await localReview({ repo, ...(await change(repo)) });
    assert.deepEqual(called(rerun), ["claude", "codex"], rerun.output);
    assert.doesNotMatch(rerun.output, REUSED);
  });
}

test("a damaged file of saved outputs runs both models", async (context) => {
  const repo = await localRepository(context);
  const failed = await localReview({ repo, env: CODEX_FAILS });
  assert.equal(failed.status, 2, failed.output);
  await readFile(outputsFile(repo), "utf8");
  await writeFile(outputsFile(repo), "{ not json");

  const rerun = await localReview({ repo });
  assert.equal(rerun.status, 0, rerun.output);
  assert.deepEqual(called(rerun), ["claude", "codex"]);
});
