import { sectionLines } from "./pr-intent.ts";
import { fail, git } from "./template-files.ts";

const FIX_TITLE = /^(?:bug|hot)?fix(?:e[sd])?\b/i;
const FIX_BRANCH = /^(?:bug|hot)?fix\//i;
const TEST_FILE =
  /\.(?:test|(?:\w+-)?spec|e2e)\.[cm]?[jt]sx?$|(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$/;
const ENTRY =
  /^(?:[-*] )?(Test|Existing test|Before|Cosmetic|Exception):[ \t]*(.*)$/i;
const GUIDE = "See .agents/core/development/fix-bug.md#record-the-proof.";

export interface FixText {
  title: string;
  body: string | null;
  branch: string;
}

/**
 * Says what the description of a bug fix lacks. The review judges whether the
 * test shows the bug, and finds a fix that its title and branch do not name.
 */
export function regressionProblem({
  title,
  body,
  branch,
  changed,
  exists,
}: FixText & {
  /** Files that the change adds, edits or deletes. */
  changed: string[];
  exists: (file: string) => boolean;
}): string | undefined {
  const section = sectionLines(body, "Regression test");
  const named = FIX_TITLE.test(title.trim()) || FIX_BRANCH.test(branch);
  if (section.length === 0) {
    return named && changed.some((file) => !file.endsWith(".md"))
      ? `This pull request fixes a bug, so its description needs "## Regression test". ${GUIDE}`
      : undefined;
  }
  const entries = section.flatMap((line) => {
    const [, name = "", value = ""] = ENTRY.exec(line) ?? [];
    return name
      ? [{ name: name.toLowerCase(), value: value.replaceAll("`", "").trim() }]
      : [];
  });
  const empty = entries.find(({ value }) => !value);
  if (empty) {
    return `"${empty.name}:" under "## Regression test" has no text. ${GUIDE}`;
  }
  const has = (name: string) => entries.some((entry) => entry.name === name);
  const tests = entries.filter(({ name }) => name.endsWith("test"));
  for (const { name, value } of tests) {
    if (!TEST_FILE.test(value) || !exists(value)) {
      return `"${value}" under "## Regression test" is not a test file of this commit. ${GUIDE}`;
    }
    if (name !== "test" && changed.includes(value)) {
      return `This pull request changes ${value}, so write "Test:" instead of "Existing test:". ${GUIDE}`;
    }
    if (name === "test" && !changed.includes(value)) {
      return `This pull request does not change ${value}. Add the regression test, or write "Existing test:" if it already failed without the fix. ${GUIDE}`;
    }
  }
  if (tests.length > 0) {
    return has("before")
      ? undefined
      : `"## Regression test" needs "Before:" with the failure that you saw without the fix. ${GUIDE}`;
  }
  return has("cosmetic") || has("exception")
    ? undefined
    : `"## Regression test" names no test. ${GUIDE}`;
}

export function requireRegressionTest(
  root: string,
  pull: { title: string; body: string | null },
) {
  const command = (...args: string[]) => git({ root, args }).stdout;
  const tracked = new Set(command("ls-files", "-z").split("\0"));
  const problem = regressionProblem({
    ...pull,
    branch: command("branch", "--show-current"),
    changed: command(
      "diff",
      "--name-only",
      "--no-renames",
      "origin/main...HEAD",
    ).split("\n"),
    exists: (file) => tracked.has(file),
  });
  if (problem) {
    fail(problem);
  }
}
