import { pullTextHash } from "./agent-review-local-pass.ts";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  OVERRIDE,
  commitAll,
  finding,
  git,
  note,
} from "./agent-review-fixtures.ts";
import {
  WORKFLOW,
  localRepository,
  localReview,
  modelCalls,
  type Review,
  type Setup,
} from "./agent-review-local-fixture.ts";

const overrideFinding = finding({ quote: OVERRIDE });
const decisionFinding = finding({
  rule: "decision-change",
  quote: "# The plan",
  explanation: "Changes a recorded decision.",
});
const setupNote = note({
  quote: "Run `pnpm run db:reset` for a new database.",
});
const CODEX_FAILS = { FAKE_CODEX_MESSAGE: "" };
const BOTH_FAIL = {
  FAKE_CLAUDE_STATUS: "1",
  FAKE_CLAUDE_OUTPUT: "",
  FAKE_CODEX_MESSAGE: "",
};
const SAME_REVIEW =
  /already checked \w+ with the same merge base, title and description, so the models did not run again/;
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

test("an identical rerun after a complete review prints the open issues with their IDs, without the models and without a pass", async (context) => {
  const repo = await localRepository(context);
  const result = path.join(repo.directory, ".git/result.json");
  const first = await localReview({
    repo,
    claude: { findings: [overrideFinding, decisionFinding] },
    codex: { findings: [], notes: [setupNote] },
  });
  assert.equal(first.status, 1, first.output);

  const again = await localReview({
    repo,
    env: { AGENT_REVIEW_RESULT: result },
  });
  assert.equal(again.status, 1, again.output);
  assert.deepEqual(called(again), []);
  assert.match(
    again.output,
    /F1 override \(fix-required\) at docs\/agents\/plan\.md:3/,
  );
  assert.match(again.output, /F2 decision-change \(maintainer-approval\)/);
  assert.match(
    again.output,
    /N1 note \(nonblocking\) at docs\/agents\/setup\.md/,
  );
  assert.match(again.output, SAME_REVIEW);
  assert.match(again.output, /2 open findings\. Approve them/);
  await assert.rejects(readFile(result), { code: "ENOENT" });
});

test("an identical rerun passes without the models after the approval of each open finding", async (context) => {
  const repo = await localRepository(context);
  const first = await localReview({
    repo,
    claude: { findings: [decisionFinding] },
  });
  assert.equal(first.status, 1, first.output);
  const blocked = await localReview({ repo });
  assert.equal(blocked.status, 1, blocked.output);
  assert.deepEqual(called(blocked), []);

  // The change that `pnpm run review:approve F1` makes.
  const saved = JSON.parse(await readFile(stateFile(repo), "utf8")) as {
    issues: Record<string, unknown>[];
  };
  saved.issues[0] = {
    ...saved.issues[0],
    status: "accepted",
    acceptedBy: "Owner",
    acceptedIn: 1,
  };
  await writeFile(stateFile(repo), JSON.stringify(saved));
  const result = path.join(repo.directory, ".git/result.json");
  const passed = await localReview({
    repo,
    env: { AGENT_REVIEW_RESULT: result },
  });
  assert.equal(passed.status, 0, passed.output);
  assert.deepEqual(called(passed), []);
  assert.match(passed.output, /no finding is open \(1 accepted finding\)/);
  assert.equal(JSON.parse(await readFile(result, "utf8")).head, repo.head);
});

test("text edits on a passed PR refresh the sign-off without models", async (context) => {
  const repo = await localRepository(context);
  const body = "## Intent\nExplain the plan.";
  const title = "Explain the plan";
  const first = await localReview({ repo, body });
  assert.equal(first.status, 0, first.output);
  const result = path.join(repo.directory, ".git/result.json");
  const env = { AGENT_REVIEW_RESULT: result };
  for (const edit of [
    { title, body },
    { title, body: body + " More." },
    { title, body: "A project with the intent check turned off." },
  ]) {
    const next = await localReview({ repo, env, ...edit });
    assert.equal(next.status, 0, next.output);
    assert.deepEqual(called(next), []);
    assert.equal(
      JSON.parse(await readFile(result, "utf8")).text,
      pullTextHash(edit),
    );
  }
  const failed = await localReview({ repo, title: " ", body });
  assert.equal(failed.status, 2, failed.output);
  assert.match(failed.output, /nonempty pull request title/);
  assert.deepEqual(called(failed), []);
});

test("an exception added after a pass runs the review of the description", async (context) => {
  const repo = await localRepository(context);
  const body = "## Intent\nExplain the plan.";
  const first = await localReview({ repo, body });
  assert.equal(first.status, 0, first.output);
  const edited = await localReview({
    repo,
    body: `${body}\n\n## Regression test\nException: No printer.`,
  });
  assert.deepEqual(called(edited), ["claude"], edited.output);
  assert.match(edited.output, /check only the title and the description/);
});

const rerunChanges: [
  string,
  { body?: string; args?: string[] },
  string[],
  RegExp,
][] = [
  [
    "--full",
    { args: ["--full"] },
    ["claude", "codex"],
    /look for new problems in each change/,
  ],
  [
    "another description",
    { body: "Another description." },
    ["claude"],
    /check only the title and the description/,
  ],
];
for (const [name, options, models, scope] of rerunChanges) {
  test(`after a complete review with an open finding, ${name} runs the models`, async (context) => {
    const repo = await localRepository(context);
    const first = await localReview({
      repo,
      claude: { findings: [overrideFinding] },
    });
    assert.equal(first.status, 1, first.output);

    const rerun = await localReview({ repo, ...options });
    assert.deepEqual(called(rerun), models, rerun.output);
    assert.match(rerun.output, scope);
    assert.doesNotMatch(rerun.output, SAME_REVIEW);
  });
}

test("a state from a run with failed models does not count as a complete review", async (context) => {
  const repo = await localRepository(context);
  const first = await localReview({
    repo,
    claude: { findings: [overrideFinding] },
  });
  assert.equal(first.status, 1, first.output);
  const failed = await localReview({
    repo,
    body: "Another description.",
    env: BOTH_FAIL,
  });
  assert.equal(failed.status, 2, failed.output);

  const rerun = await localReview({ repo });
  assert.deepEqual(called(rerun), ["claude"], rerun.output);
  assert.doesNotMatch(rerun.output, SAME_REVIEW);
});

test("after a pass, the finding of a --full run with a failed model stays open in the next run", async (context) => {
  const repo = await localRepository(context);
  const passed = await localReview({ repo });
  assert.equal(passed.status, 0, passed.output);
  const failed = await localReview({
    repo,
    args: ["--full"],
    claude: { findings: [overrideFinding] },
    env: CODEX_FAILS,
  });
  assert.equal(failed.status, 2, failed.output);

  // The models find nothing now, so only the state that the failed run
  // wrote keeps the finding.
  const rerun = await localReview({ repo });
  assert.equal(rerun.status, 1, rerun.output);
  assert.deepEqual(called(rerun), ["claude", "codex"], rerun.output);
  assert.match(rerun.output, /F1 override \(fix-required\)/);
  assert.doesNotMatch(rerun.output, SAME_REVIEW);
});

const RULES_FILE = ".agents/review/project-rules.md";
const rulesText = (item: string) =>
  `# Project rules\n\n## Blocking rules\n\n${item}\n\n### project-rule\n\nReport nothing.\n`;

/** Puts a list of blocking rules on `main`, and not on the branch. */
async function mergeBlockingRules(repo: Setup, rule: string): Promise<void> {
  const { directory } = repo;
  const file = path.join(directory, RULES_FILE);
  git(directory, "switch", "--quiet", "-C", "rules", repo.base);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, rulesText(`- \`${rule}\``));
  commitAll(directory, "List the blocking rules");
  git(directory, "push", "--quiet", "--force", "origin", "HEAD:main");
  git(directory, "switch", "--quiet", "feature-test");
}

test("a finding of a rule that does not block passes with a suggested issue", async (context) => {
  const repo = await localRepository(context);
  await mkdir(path.join(repo.directory, ".beads"));
  await mergeBlockingRules(repo, "access-control");
  const result = path.join(repo.directory, ".git/result.json");
  const explanation = "The plan's text names a removed step.";
  const review = {
    repo,
    claude: { findings: [{ ...overrideFinding, explanation }] },
    env: { AGENT_REVIEW_RESULT: result },
  };
  const first = await localReview(review);
  const again = await localReview(review);

  assert.deepEqual(called(first), ["claude", "codex"]);
  assert.deepEqual(called(again), []);
  for (const { status, output } of [first, again]) {
    assert.equal(status, 0, output);
    assert.match(output, /F1 override \(nonblocking\)/);
    assert.ok(
      output.includes(
        "F1: pnpm exec bd create --title='The plan'\\''s text names a removed step.'",
      ),
      output,
    );
  }
  assert.ok(JSON.parse(await readFile(result, "utf8")).head);
});

test("a finding of a blocking rule stays apart from another finding on the same text", async (context) => {
  const repo = await localRepository(context);
  await mergeBlockingRules(repo, "override");
  const review = await localReview({
    repo,
    claude: { findings: [{ ...overrideFinding, rule: "stale-document" }] },
    codex: { findings: [overrideFinding] },
  });
  assert.equal(review.status, 1, review.output);
  assert.match(review.output, /override \(fix-required\)/);
  assert.match(review.output, /stale-document \(nonblocking\)/);
});

test("a secret blocks without a place in the list", async (context) => {
  const repo = await localRepository(context);
  await mergeBlockingRules(repo, "override");
  const file = "docs/agents/access.md";
  const quote = "The access word is example.";
  await writeFile(path.join(repo.directory, file), `${quote}\n`);
  commitAll(repo.directory, "Add the access word");
  const review = await localReview({
    repo,
    claude: { findings: [finding({ rule: "secret", file, quote })] },
  });
  assert.equal(review.status, 1, review.output);
  assert.match(review.output, /F1 secret \(fix-required\)/);
});

test("an accepted finding opens again when its rule starts to block", async (context) => {
  const repo = await localRepository(context);
  await mergeBlockingRules(repo, "access-control");
  const review = { repo, claude: { findings: [overrideFinding] } };
  const first = await localReview(review);
  assert.equal(first.status, 0, first.output);
  const state = path.join(
    repo.directory,
    ".git/agent-review-local/feature-test.json",
  );
  const saved = await readFile(state, "utf8");
  assert.match(saved, /"status":\s*"open"/);
  await writeFile(
    state,
    saved.replace(/"status":\s*"open"/, '"status":"accepted"'),
  );
  await mergeBlockingRules(repo, "override");
  // Another description starts the models, because a finding is open again.
  const body = "Another description.";
  const edited = await localReview({ ...review, body });
  assert.deepEqual(called(edited), ["claude"]);
  assert.equal(edited.status, 1, edited.output);
  const earlier = await readFile(
    path.join(repo.directory, ".agent-review/earlier-issues.md"),
    "utf8",
  );
  assert.match(earlier, /## F1: override in/);
  const again = await localReview({ ...review, body });
  assert.deepEqual(called(again), []);
  assert.equal(again.status, 1, again.output);
  assert.match(again.output, /F1 override \(fix-required\)/);

  const answer = {
    findings: [],
    earlier: [{ id: "F1", status: "addressed" as const }],
  };
  const fixed = await localReview({
    repo,
    body: "The description that fixes it.",
    claude: answer,
    codex: answer,
  });
  assert.equal(fixed.status, 0, fixed.output);
  assert.match(fixed.output, /F1 is fixed/);
});

test("an unknown name in the merged list stops the review", async (context) => {
  const repo = await localRepository(context);
  await mergeBlockingRules(repo, "acess-control");
  const review = await localReview({ repo });
  assert.equal(review.status, 2, review.output);
  assert.match(review.output, /lists acess-control/);
});

test("a branch without a blocking rule of main must merge main", async (context) => {
  const repo = await localRepository(context);
  const passed = await localReview({ repo });
  assert.equal(passed.status, 0, passed.output);
  await mergeBlockingRules(repo, "project-rule");
  const review = await localReview({ repo });
  assert.equal(review.status, 2, review.output);
  assert.match(review.output, /need project-rule, which this branch does not/);
  assert.deepEqual(called(review), []);
});

test("a branch cannot loosen its own review", async (context) => {
  const repo = await localRepository(context);
  const file = path.join(repo.directory, RULES_FILE);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, rulesText("- `access-control`"));
  commitAll(repo.directory, "List the blocking rules");
  const review = await localReview({
    repo,
    claude: { findings: [overrideFinding] },
  });
  assert.equal(review.status, 1, review.output);
  assert.match(review.output, /F1 override \(fix-required\)/);
});

for (const [item, message] of [
  ["- `acess-control`", /lists acess-control, which the review does not have/],
  ["- `override`\n- access-control", /not as "- access-control"/],
  ["- `override`\n2. `access-control`", /not as "2\. `access-control`"/],
] as const) {
  test(`the list "${item.replace("\n", " ")}" stops the review`, async (context) => {
    const repo = await localRepository(context);
    const file = path.join(repo.directory, RULES_FILE);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, rulesText(item));
    commitAll(repo.directory, "List the blocking rules");
    const review = await localReview({ repo });
    assert.equal(review.status, 2, review.output);
    assert.match(review.output, message);
  });
}
