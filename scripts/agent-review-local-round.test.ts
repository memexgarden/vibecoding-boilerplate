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
  callOf,
  localRepository,
  localReview,
  modelCalls,
  type Review,
  type Setup,
} from "./agent-review-local-fixture.ts";
import { SMALL_FIX } from "./agent-review-local-round.ts";

const overrideFinding = finding({ quote: OVERRIDE });
const setupNote = note({
  quote: "Run `pnpm run db:reset` for a new database.",
});
const addressed = {
  findings: [],
  earlier: [{ id: "F1", status: "addressed" }],
};
const BOTH = ["claude", "codex"];

const called = (review: Review): string[] =>
  modelCalls(review)
    .map((call) => call.call)
    .toSorted();
const lines = (count: number, text = "Line") =>
  Array.from({ length: count }, (_, index) => `${text} ${index}\n`).join("");
const change = async (repo: Setup, file: string, text: string) => {
  const target = path.join(repo.directory, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, text);
  return commitAll(repo.directory, `Change ${file}`);
};
const earlierIssues = (repo: Setup) =>
  readFile(
    path.join(repo.directory, ".agent-review/earlier-issues.md"),
    "utf8",
  );
const issuesOf = async (repo: Setup) =>
  (
    JSON.parse(
      await readFile(
        path.join(repo.directory, ".git/agent-review-local/feature-test.json"),
        "utf8",
      ),
    ) as { issues: { id: string; status: string }[] }
  ).issues.map(({ id, status }) => [id, status]);

for (const [reporter, model] of [
  ["claude", "claude"],
  ["codex", "codex"],
  ["both", "codex"],
] as const) {
  test(`a small fix of a finding from ${reporter} runs only ${model}`, async (context) => {
    const repo = await localRepository(context);
    const found = { findings: [overrideFinding] };
    const first = await localReview({
      repo,
      ...(reporter === "both"
        ? { claude: found, codex: found }
        : { [reporter]: found }),
    });
    assert.equal(first.status, 1, first.output);
    assert.deepEqual(called(first), BOTH);

    await change(repo, "docs/agents/plan.md", "# The plan\n");
    const fixed = await localReview({ repo, [model]: addressed });
    assert.equal(fixed.status, 0, fixed.output);
    assert.deepEqual(called(fixed), [model]);
    assert.match(fixed.output, /A small follow-up: 2 changed lines in 1 file/);
    assert.match(fixed.output, /F1 is fixed/);
  });
}

test("a small fix that leaves the finding open does not pass", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo, codex: { findings: [overrideFinding] } });
  await change(repo, "src/more.md", "# More\n");
  const review = await localReview({
    repo,
    codex: { findings: [], earlier: [{ id: "F1", status: "open" }] },
  });
  assert.equal(review.status, 1, review.output);
  assert.deepEqual(called(review), ["codex"]);
});

test("a failure of the only model gives no pass, and the next run calls it again", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  await change(repo, "src/more.md", "# More\n");
  const failed = await localReview({
    repo,
    env: { FAKE_CODEX_MESSAGE: "" },
  });
  assert.equal(failed.status, 2, failed.output);
  assert.deepEqual(called(failed), ["codex"]);
  const again = await localReview({ repo });
  assert.equal(again.status, 0, again.output);
  assert.deepEqual(called(again), ["codex"]);
});

test("a fix with too many lines or too many files runs both models", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  await change(repo, "src/long.md", lines(SMALL_FIX.lines + 1));
  const long = await localReview({ repo });
  assert.equal(long.status, 0, long.output);
  assert.deepEqual(called(long), BOTH);

  for (let index = 0; index <= SMALL_FIX.files; index += 1) {
    await writeFile(path.join(repo.directory, `src/${index}.md`), "# File\n");
  }
  commitAll(repo.directory, "Add files");
  const wide = await localReview({ repo });
  assert.equal(wide.status, 0, wide.output);
  assert.deepEqual(called(wide), BOTH);
});

test("small fixes that add up to a large one run both models, which read each change since both read the branch", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  const half = Math.ceil(SMALL_FIX.lines * 0.6);
  await change(repo, "src/one.md", lines(half));
  const one = await localReview({ repo });
  assert.deepEqual(called(one), ["codex"], one.output);

  const second = await change(repo, "src/two.md", lines(half));
  const two = await localReview({ repo });
  assert.equal(two.status, 0, two.output);
  assert.deepEqual(called(two), BOTH);
  assert.match(two.output, new RegExp(`the changes after ${repo.head}`));

  // The count starts again after a review of both models.
  await change(repo, "src/three.md", lines(half));
  const three = await localReview({ repo });
  assert.deepEqual(called(three), ["codex"], three.output);
  assert.match(three.output, new RegExp(`the changes after ${second}`));
});

test("a small fix checks blocking findings and touched files again, and other notes stay open", async (context) => {
  const repo = await localRepository(context);
  const first = await localReview({
    repo,
    codex: {
      findings: [overrideFinding],
      notes: [
        setupNote,
        note({ file: "docs/agents/plan.md", quote: "# The plan" }),
      ],
    },
  });
  assert.equal(first.status, 1, first.output);
  const ids = (await issuesOf(repo)).map(([id]) => id);
  assert.equal(ids.length, 3, first.output);

  await change(repo, "docs/agents/plan.md", "# The plan\n");
  const fixed = await localReview({ repo, codex: addressed });
  assert.equal(fixed.status, 0, fixed.output);
  assert.match(fixed.output, /it checks 2 of 3 open issues again/);
  const earlier = await earlierIssues(repo);
  assert.match(earlier, /## F1: /);
  assert.match(earlier, /in docs\/agents\/plan\.md:1/);
  assert.doesNotMatch(earlier, /setup\.md/);
  assert.deepEqual(
    (await issuesOf(repo)).filter(([, status]) => status === "open").length,
    2,
  );
});

test("both models check a fix of a small round again, so a later revert of it does not pass", async (context) => {
  const repo = await localRepository(context);
  const plan = "docs/agents/plan.md";
  const text = await readFile(path.join(repo.directory, plan), "utf8");
  await localReview({ repo, codex: { findings: [overrideFinding] } });
  await change(repo, plan, "# The plan\n");
  const fixed = await localReview({ repo, codex: addressed });
  assert.equal(fixed.status, 0, fixed.output);

  await writeFile(path.join(repo.directory, plan), text);
  await change(repo, "src/long.md", lines(SMALL_FIX.lines + 1));
  const open = { findings: [], earlier: [{ id: "F1", status: "open" }] };
  const reverted = await localReview({ repo, claude: open, codex: open });
  assert.deepEqual(called(reverted), BOTH, reverted.output);
  assert.match(await earlierIssues(repo), /## F1: /);
  assert.equal(reverted.status, 1, reverted.output);
});

test("a note that stayed open without its quote stays open in a small round that does not check it", async (context) => {
  const repo = await localRepository(context);
  const setup = "docs/agents/setup.md";
  await localReview({ repo, codex: { findings: [], notes: [setupNote] } });
  await change(repo, setup, "# Setup\n");
  const kept = await localReview({
    repo,
    codex: { findings: [], earlier: [{ id: "N1", status: "open" }] },
  });
  assert.equal(kept.status, 0, kept.output);

  await change(repo, "src/more.md", "# More\n");
  // A review of both models makes the setup guide an untouched file.
  await change(repo, "src/long.md", lines(SMALL_FIX.lines + 1));
  const both = { findings: [], earlier: [{ id: "N1", status: "open" }] };
  await localReview({ repo, claude: both, codex: both });
  await change(repo, "src/more.md", "# Still more\n");
  const small = await localReview({ repo });
  assert.equal(small.status, 0, small.output);
  assert.match(small.output, /it checks 0 of 1 open issue again/);
  assert.deepEqual(await issuesOf(repo), [["N1", "open"]]);
});

test("a small round checks a note again when it removes the file that the round before it added", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  await change(repo, "src/more.md", "# More\n");
  await localReview({
    repo,
    codex: {
      findings: [],
      notes: [note({ file: "src/more.md", quote: "# More" })],
    },
  });
  assert.deepEqual(await issuesOf(repo), [["N1", "open"]]);
  git(repo.directory, "rm", "--quiet", "src/more.md");
  commitAll(repo.directory, "Remove it");
  const removed = await localReview({ repo });
  assert.equal(removed.status, 0, removed.output);
  assert.match(removed.output, /it checks 1 of 1 open issue again/);
  assert.deepEqual(await issuesOf(repo), [["N1", "fixed"]]);
});

test("both models read each change when a small round is not in the history any more", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  await change(repo, "src/more.md", "# More\n");
  await localReview({ repo });
  git(repo.directory, "reset", "--quiet", "--hard", repo.head);
  const rewound = await localReview({ repo });
  assert.equal(rewound.status, 0, rewound.output);
  assert.deepEqual(called(rewound), BOTH);
  assert.match(
    rewound.output,
    /each change, because \w+ is not in the history/,
  );
});

test("a failed round of both models does not lose the commit that both read", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  const small = await change(repo, "src/more.md", "# More\n");
  await localReview({ repo });
  git(repo.directory, "reset", "--quiet", "--hard", repo.head);
  const failed = await localReview({
    repo,
    env: {
      FAKE_CLAUDE_STATUS: "1",
      FAKE_CLAUDE_OUTPUT: "",
      FAKE_CODEX_MESSAGE: "",
    },
  });
  assert.equal(failed.status, 2, failed.output);

  git(repo.directory, "reset", "--quiet", "--hard", small);
  await change(repo, "src/long.md", lines(SMALL_FIX.lines + 1));
  const both = await localReview({ repo });
  assert.deepEqual(called(both), BOTH, both.output);
  assert.match(both.output, new RegExp(`the changes after ${repo.head}`));
});

test("--full runs both models after a small fix", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  await change(repo, "src/more.md", "# More\n");
  const full = await localReview({ repo, args: ["--full"] });
  assert.equal(full.status, 0, full.output);
  assert.deepEqual(called(full), BOTH);
});

test("a merge of main runs both models", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  const { directory } = repo;
  git(directory, "switch", "--quiet", "-C", "other", repo.base);
  await change(repo, "docs/agents/setup.md", "# Setup\n");
  git(directory, "push", "--quiet", "origin", "HEAD:main");
  git(directory, "switch", "--quiet", "feature-test");
  git(
    directory,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "merge",
    "--quiet",
    "--no-edit",
    "other",
  );
  const merged = await localReview({ repo });
  assert.equal(merged.status, 0, merged.output);
  assert.deepEqual(called(merged), BOTH);
});

test("the first check of a new pull request's text runs one model", async (context) => {
  const repo = await localRepository(context);
  const PULLS =
    "GET repos/acme/project/pulls?head=acme:feature-test&state=open";
  const before = await localReview({ repo, answers: { [PULLS]: [] } });
  assert.equal(before.status, 0, before.output);
  assert.deepEqual(called(before), BOTH);
  const opened = await localReview({ repo });
  assert.equal(opened.status, 0, opened.output);
  assert.deepEqual(called(opened), ["codex"]);
  assert.match(
    callOf(opened, "codex").args.at(-1) ?? "",
    /Title: Add the plan/,
  );
});
