import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { pullTextHash } from "./agent-review-local-pass.ts";
import {
  COMMENTS,
  OVERRIDE,
  POSTED,
  argAfter,
  bot,
  boxes,
  commitAll,
  editsAnswer,
  finding,
  git,
  issue,
  masterComment,
  repoRoot,
  versions,
} from "./agent-review-fixtures.ts";
import {
  LOGIN,
  WORKFLOW,
  callOf,
  localRepository,
  localReview,
  modelCalls,
} from "./agent-review-local-fixture.ts";

const overrideFinding = finding({ quote: OVERRIDE });

test("the local review runs both models with the prompt and the settings of CI, and writes to no login and to no GitHub resource", async (context) => {
  const repo = await localRepository(context);
  const review = await localReview({ repo });

  assert.equal(review.status, 0, review.output);
  const workflow = await readFile(path.join(repoRoot, WORKFLOW), "utf8");
  const setting = (name: string) =>
    workflow.match(new RegExp(`^ +${name}: (\\S+)$`, "m"))?.[1];
  const claude = callOf(review, "claude");
  assert.match(argAfter(claude.args, "-p"), /Title: Add the plan/);
  assert.equal(argAfter(claude.args, "--model"), setting("CLAUDE_MODEL"));
  assert.equal(argAfter(claude.args, "--effort"), setting("CLAUDE_EFFORT"));
  const codex = callOf(review, "codex");
  assert.match(codex.args.at(-1) ?? "", /Title: Add the plan/);
  assert.equal(argAfter(codex.args, "--model"), setting("CODEX_MODEL"));
  assert.ok(codex.args.includes("--ignore-user-config"));
  assert.equal(codex.login, LOGIN);
  assert.equal(
    await readFile(path.join(repo.codexHome, "auth.json"), "utf8"),
    LOGIN,
  );
  assert.deepEqual(await readdir(repo.codexHome), ["auth.json"]);
  assert.ok(!(await readdir(repo.directory)).includes("agent-review-codex"));
  assert.deepEqual(
    review.calls.filter((call) => /^(POST|PATCH|PUT|DELETE) /.test(call.call)),
    [],
  );
  assert.match(review.output, /\[claude\] /);
  assert.match(review.output, /\[codex\] /);
});

test("the local review exits with 1 for an open finding, 0 for none, and 2 for a failed model", async (context) => {
  const repo = await localRepository(context);

  const open = await localReview({
    repo,
    claude: { findings: [overrideFinding] },
    codex: { findings: [overrideFinding] },
  });
  assert.equal(open.status, 1, open.output);
  assert.match(
    open.output,
    /F1 override \(fix-required\) at docs\/agents\/plan\.md:3/,
  );
  assert.match(open.output, /Found by: Claude, Codex/);
  assert.match(open.output, /1 open findings/);

  // Without --full, the same input gives the open finding again without the
  // models.
  const failed = await localReview({
    repo,
    args: ["--full"],
    env: {
      FAKE_CLAUDE_STATUS: "1",
      FAKE_CLAUDE_OUTPUT: "",
      FAKE_CODEX_MESSAGE: "",
    },
  });
  assert.equal(failed.status, 2, failed.output);
  assert.match(failed.output, /Claude failed/);

  const clean = await localReview({
    repo,
    claude: { findings: [], earlier: [{ id: "F1", status: "addressed" }] },
    codex: { findings: [], earlier: [{ id: "F1", status: "addressed" }] },
  });
  assert.equal(clean.status, 0, clean.output);
});

test("the second local review gives the open issues to the models, reads only the new commits, and reports a fixed issue", async (context) => {
  const repo = await localRepository(context);
  const first = await localReview({
    repo,
    claude: { findings: [overrideFinding] },
  });
  assert.equal(first.status, 1, first.output);
  assert.match(first.output, /each change, because no earlier review/);

  await writeFile(path.join(repo.directory, "src/more.md"), "# More\n");
  commitAll(repo.directory, "More");
  const second = await localReview({
    repo,
    claude: { findings: [], earlier: [{ id: "F1", status: "addressed" }] },
    codex: { findings: [], earlier: [{ id: "F1", status: "addressed" }] },
  });

  assert.equal(second.status, 0, second.output);
  assert.match(
    argAfter(callOf(second, "claude").args, "-p"),
    new RegExp(
      `After the review of commit ${repo.head}, 1 finding and 0 notes need a status`,
    ),
  );
  const earlier = await readFile(
    path.join(repo.directory, ".agent-review/earlier-issues.md"),
    "utf8",
  );
  assert.match(earlier, /## F1: override in docs\/agents\/plan\.md:3/);
  assert.match(second.output, new RegExp(`the changes after ${repo.head}`));
  assert.match(second.output, /F1 is fixed/);
  assert.match(second.output, /0 open findings, 0 open notes, 1 fixed issues/);
});

test("the local review refuses a working tree with changes, and calls no model", async (context) => {
  const repo = await localRepository(context);
  await writeFile(path.join(repo.directory, "src/more.md"), "# More\n");
  const review = await localReview({ repo });

  assert.equal(review.status, 2, review.output);
  assert.match(review.output, /commit first/);
  assert.equal(
    review.calls.filter((call) => ["claude", "codex"].includes(call.call))
      .length,
    0,
  );
});

test("--full reads each change after an earlier run, and still gives the open issues to the models", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo, claude: { findings: [overrideFinding] } });
  await writeFile(path.join(repo.directory, "src/more.md"), "# More\n");
  commitAll(repo.directory, "More");

  const full = await localReview({
    repo,
    args: ["--full"],
    claude: { findings: [], earlier: [{ id: "F1", status: "addressed" }] },
    codex: { findings: [], earlier: [{ id: "F1", status: "addressed" }] },
  });
  assert.equal(full.status, 0, full.output);
  assert.match(full.output, /A full review, because --full was given\./);
  assert.match(full.output, /look for new problems in each change/);
  assert.match(
    argAfter(callOf(full, "claude").args, "-p"),
    /1 finding and 0 notes need a status/,
  );
});

test("an unknown argument exits with 2 and calls no model", async (context) => {
  const repo = await localRepository(context);
  const review = await localReview({ repo, args: ["--partial"] });
  assert.equal(review.status, 2, review.output);
  assert.match(review.output, /Usage: pnpm run review:local \[--full\]/);
  assert.equal(modelCalls(review).length, 0);
});

test("the local review writes its result for pr:ready only when it passes", async (context) => {
  const repo = await localRepository(context);
  const file = path.join(repo.directory, ".git/result.json");
  const env = { AGENT_REVIEW_RESULT: file };

  const open = await localReview({
    repo,
    env,
    claude: { findings: [overrideFinding] },
  });
  assert.equal(open.status, 1, open.output);
  await assert.rejects(readFile(file), { code: "ENOENT" });

  const addressed = {
    findings: [],
    earlier: [{ id: "F1", status: "addressed" }],
  };
  const passed = await localReview({
    repo,
    env,
    body: "A reason.",
    claude: addressed,
    codex: addressed,
  });
  assert.equal(passed.status, 0, passed.output);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), {
    head: repo.head,
    base: repo.base,
    pull: 7,
    text: pullTextHash({ title: "Add the plan", body: "A reason." }),
  });
});

test("after local approval, review:local passes without calling models again and writes approved findings", async (context) => {
  const repo = await localRepository(context);
  const decisionFinding = finding({
    rule: "decision-change",
    quote: OVERRIDE,
    explanation: "Changes a recorded decision.",
  });
  const first = await localReview({
    repo,
    claude: { findings: [decisionFinding] },
  });
  assert.equal(first.status, 1, first.output);

  const statePath = path.join(
    repo.directory,
    ".git/agent-review-local/feature-test.json",
  );
  const saved = JSON.parse(await readFile(statePath, "utf8")) as {
    issues: Record<string, unknown>[];
  };
  saved.issues[0] = {
    ...saved.issues[0],
    status: "accepted",
    acceptedBy: "Owner",
    acceptedIn: 1,
  };
  await writeFile(statePath, JSON.stringify(saved));

  const resultFile = path.join(repo.directory, ".git/result.json");
  const second = await localReview({
    repo,
    env: { AGENT_REVIEW_RESULT: resultFile },
  });
  assert.equal(second.status, 0, second.output);
  assert.equal(modelCalls(second).length, 0);
  assert.match(second.output, /already checked .*1 accepted finding/);
  const written = JSON.parse(await readFile(resultFile, "utf8")) as {
    approved: { rule: string; file: string; quote: string }[];
  };
  assert.equal(written.approved.length, 1);
  assert.equal(written.approved[0]?.rule, "decision-change");
  assert.equal(written.approved[0]?.file, "docs/agents/plan.md");
});

test("a local review at the reviewed head after an approval reads no change again, and keeps the IDs of the issues", async (context) => {
  const repo = await localRepository(context);
  const first = await localReview({
    repo,
    claude: {
      findings: [
        finding({ rule: "decision-change", quote: OVERRIDE }),
        finding({ rule: "stale-document", quote: "# The plan" }),
      ],
    },
  });
  assert.equal(first.status, 1, first.output);
  const statePath = path.join(
    repo.directory,
    ".git/agent-review-local/feature-test.json",
  );
  const saved = JSON.parse(await readFile(statePath, "utf8")) as {
    issues: Record<string, unknown>[];
  };
  saved.issues[0] = {
    ...saved.issues[0],
    status: "accepted",
    acceptedBy: "Owner",
    acceptedIn: 1,
  };
  // A state without `complete`, as from a version before it, makes the
  // models run again at the same head instead of the saved open issues.
  Reflect.deleteProperty(saved, "complete");
  await writeFile(statePath, JSON.stringify(saved));

  const second = await localReview({
    repo,
    claude: {
      findings: [
        { ...finding({ rule: "decision-change", quote: OVERRIDE }), line: 4 },
        { ...finding({ rule: "stale-document", quote: "The plan" }), line: 2 },
      ],
      earlier: [{ id: "F2", status: "open" }],
    },
  });
  assert.equal(second.status, 1, second.output);
  assert.match(
    second.output,
    new RegExp(
      `the changes after ${repo.head}, because earlier reviews read each change up to ${repo.head.slice(0, 7)}\\.`,
    ),
  );
  assert.doesNotMatch(second.output, /read the same head/);
  assert.match(
    argAfter(callOf(second, "claude").args, "-p"),
    /so this review looks for new problems only after/,
  );
  const issues = (
    JSON.parse(await readFile(statePath, "utf8")) as {
      issues: { id: string; status: string; line: number }[];
    }
  ).issues.map(({ id, status, line }) => [id, status, line]);
  assert.deepEqual(issues, [
    ["F1", "accepted", 3],
    ["F2", "open", 1],
  ]);
});

test("the local review counts findings accepted in the CI master comment", async (context) => {
  const repo = await localRepository(context);
  const decisionFinding = finding({
    rule: "decision-change",
    quote: OVERRIDE,
    explanation: "Changes a recorded decision.",
  });
  const master = masterComment({
    issues: [
      issue("F9", {
        rule: "decision-change",
        file: "docs/agents/plan.md",
        quote: OVERRIDE,
        status: "accepted",
        acceptedBy: "Owner",
      }),
    ],
  });
  const review = await localReview({
    repo,
    claude: { findings: [decisionFinding] },
    answers: {
      [`GET ${COMMENTS}`]: [bot(master.body, 99)],
      "POST graphql": { data: {} },
    },
  });
  assert.equal(review.status, 0, review.output);
  assert.match(review.output, /F1 is accepted by Owner\./);
});

test("clearing a CI acceptance checkbox drops the saved local acceptance and reopens the finding", async (context) => {
  const repo = await localRepository(context);
  const decisionFinding = finding({
    rule: "decision-change",
    quote: OVERRIDE,
    explanation: "Changes a recorded decision.",
  });
  const first = await localReview({
    repo,
    claude: { findings: [decisionFinding] },
  });
  assert.equal(first.status, 1, first.output);

  const statePath = path.join(
    repo.directory,
    ".git/agent-review-local/feature-test.json",
  );
  const saved = JSON.parse(await readFile(statePath, "utf8")) as {
    issues: Record<string, unknown>[];
  };
  saved.issues[0] = {
    ...saved.issues[0],
    status: "accepted",
    acceptedBy: "Owner",
    acceptedIn: 1,
  };
  await writeFile(statePath, JSON.stringify(saved));

  const master = masterComment({
    issues: [
      issue("F9", {
        rule: "decision-change",
        file: "docs/agents/plan.md",
        quote: OVERRIDE,
        status: "accepted",
        acceptedBy: "Owner",
      }),
    ],
    text: boxes({ F9: " " }),
  });
  const reopened = await localReview({
    repo,
    claude: { findings: [decisionFinding] },
    env: { TEMPLATE_MAINTAINERS: "Owner" },
    answers: {
      [`GET ${COMMENTS}`]: [bot(master.body, 99)],
      "POST graphql": editsAnswer({
        comment: versions(
          [POSTED, "github-actions", boxes({ F9: "x" })],
          ["2026-10-25T10:01:00Z", "Owner", boxes({ F9: " " })],
        ),
        threads: [],
      }),
    },
  });
  assert.equal(reopened.status, 1, reopened.output);
  assert.equal(modelCalls(reopened).length, 0);
  assert.match(reopened.output, /F1 decision-change/);
  const after = JSON.parse(await readFile(statePath, "utf8")) as {
    issues: Record<string, unknown>[];
  };
  assert.equal(after.issues[0]?.status, "open");
  assert.equal(after.issues[0]?.acceptedBy, undefined);
});

test("a finding already reopened in CI after a cleared box drops saved local acceptance", async (context) => {
  const repo = await localRepository(context);
  const decisionFinding = finding({
    rule: "decision-change",
    quote: OVERRIDE,
    explanation: "Changes a recorded decision.",
  });
  await localReview({ repo, claude: { findings: [decisionFinding] } });

  const statePath = path.join(
    repo.directory,
    ".git/agent-review-local/feature-test.json",
  );
  const saved = JSON.parse(await readFile(statePath, "utf8")) as {
    issues: Record<string, unknown>[];
  };
  saved.issues[0] = {
    ...saved.issues[0],
    status: "accepted",
    acceptedBy: "Owner",
    acceptedIn: 1,
  };
  await writeFile(statePath, JSON.stringify(saved));

  const master = masterComment({
    issues: [
      issue("F9", {
        rule: "decision-change",
        file: "docs/agents/plan.md",
        quote: OVERRIDE,
        status: "open",
        reason: "A maintainer cleared its box.",
      }),
    ],
    text: boxes({ F9: " " }),
  });
  const reopened = await localReview({
    repo,
    claude: { findings: [decisionFinding] },
    answers: {
      [`GET ${COMMENTS}`]: [bot(master.body, 99)],
      "POST graphql": { data: {} },
    },
  });
  assert.equal(reopened.status, 1, reopened.output);
  assert.equal(modelCalls(reopened).length, 0);
  assert.match(reopened.output, /F1 decision-change/);
});

test("standalone review needs neither a remote nor a CI workflow", async (context) => {
  const repo = await localRepository(context);
  git(repo.directory, "remote", "remove", "origin");
  git(repo.directory, "rm", WORKFLOW);
  commitAll(repo.directory, "Remove the hosted workflow");
  const result = await localReview({ repo, args: ["--base", repo.base] });
  assert.equal(result.status, 0, result.output);
  assert.equal(modelCalls(result).length, 2);
  assert.deepEqual(
    result.calls.filter(({ call }) =>
      /^(GET|POST|PATCH|PUT|DELETE) /.test(call),
    ),
    [],
  );
});
