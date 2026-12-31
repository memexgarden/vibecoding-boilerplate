import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { git, pullRequest, setup } from "./pr-ship-fixture.ts";
import { regressionProblem } from "./regression-test.ts";

const problem = (
  lines: string[] | undefined,
  overrides: Partial<Parameters<typeof regressionProblem>[0]> = {},
) =>
  regressionProblem({
    title: "Fix duplicate results",
    branch: "feature/results",
    body: lines ? ["## Regression test", ...lines, "## Checks"].join("\n") : "",
    changed: ["src/a.ts", "src/a.test.ts", "src/gone.test.ts"],
    exists: (file) => file !== "src/gone.test.ts",
    ...overrides,
  });

test("a fix is known by its title or its branch, unless only documents change", () => {
  for (const title of ["Fix a crash", "fix(web): crash", "Fixes a crash"]) {
    assert.match(problem(undefined, { title }) ?? "", /fixes a bug/);
  }
  const title = "Show each result once";
  assert.match(
    problem(undefined, { title, branch: "fix/results" }) ?? "",
    /fixes a bug/,
  );
  assert.equal(problem(undefined, { title }), undefined);
  assert.equal(problem(undefined, { title: "Fixture for search" }), undefined);
  assert.equal(problem(undefined, { changed: ["README.md"] }), undefined);
});

test("the unchanged pull request template names no regression test", () => {
  const body = readFileSync(
    new URL("../.github/pull_request_template.md", import.meta.url),
    "utf8",
  );
  assert.match(problem(undefined, { body }) ?? "", /fixes a bug/);
  assert.equal(problem(undefined, { body, title: "Add search" }), undefined);
});

test("a named test must exist, belong to the change and have failed before", () => {
  const before = "Before: expected 1, received 2";
  assert.equal(problem(["- Test: `src/a.test.ts`", before]), undefined);
  assert.match(problem(["Test: src/a.test.ts"]) ?? "", /needs "Before:"/);
  assert.match(problem(["Test: src/a.test.ts", "Before:"]) ?? "", /no text/);
  for (const file of ["src/a.ts", "src/gone.test.ts"]) {
    assert.match(problem([`Test: ${file}`, before]) ?? "", /not a test file/);
  }
  const old = "src/old.test.ts";
  assert.match(problem([`Test: ${old}`, before]) ?? "", /does not change/);
  assert.equal(problem([`Existing test: ${old}`, before]), undefined);
  assert.match(
    problem(["Existing test: src/a.test.ts", before]) ?? "",
    /write "Test:"/,
  );
  assert.equal(
    problem(["Existing test: src/export.api-spec.ts", before]),
    undefined,
  );
});

test("a cosmetic fix and an exception need a reason", () => {
  assert.equal(problem(["Cosmetic: screenshots below"]), undefined);
  assert.equal(problem(["Exception: needs a real printer"]), undefined);
  assert.match(problem(["Exception:"]) ?? "", /no text/);
  assert.match(problem(["None needed"]) ?? "", /names no test/);
});

test("pr:ship stops a fix without a test before the review and publishes nothing", (t) => {
  const x = setup(t);
  const head = git(x.root, "rev-parse", "HEAD");
  const [pull] = JSON.parse(pullRequest(true, head));
  const result = x.run("ship-all --local", {
    PULLS: JSON.stringify([{ ...pull, title: "Fix a crash" }]),
  });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /needs "## Regression test"/);
  assert.doesNotMatch(x.calls(), /review:local|ci:checks|pr ready/);
  assert.equal(git(x.origin, "branch", "--list", "feature/trial"), "");
});
