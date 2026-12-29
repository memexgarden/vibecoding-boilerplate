import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  PROJECT_RULES_FILE,
  PROMPT_FILE,
  RULE_HEADING,
  SENSITIVE_RULES,
  root,
} from "./agent-review-constants.ts";
import { kindOf } from "./agent-review-shared.ts";
import type { Issue } from "./agent-review-types.ts";

const workingText = (name: string): string => {
  const file = path.join(root, name);
  return existsSync(file) ? readFileSync(file, "utf8") : "";
};

/** Returns the project file from its first rule heading to its end. */
export function projectRules(): string {
  const text = workingText(PROJECT_RULES_FILE);
  const start = text.search(/^### /m);
  return start === -1 ? "" : text.slice(start).trim();
}

function rulePolicies(): Map<string, string> {
  const rules = new Map<string, string>();
  for (const text of [
    readFileSync(path.join(root, PROMPT_FILE), "utf8"),
    projectRules(),
  ]) {
    const headings = [...text.matchAll(RULE_HEADING)];
    for (const [index, heading] of headings.entries()) {
      const name = heading[1];
      if (name === undefined || rules.has(name)) {
        continue;
      }
      const body = text.slice(
        (heading.index ?? 0) + heading[0].length,
        headings[index + 1]?.index,
      );
      const policy = body.match(
        /^\s*Resolution: (fix-required|maintainer-approval)\s*\n/,
      );
      rules.set(name, policy?.[1] ?? "fix-required");
    }
  }
  return rules;
}

export const policies = rulePolicies();

/** Returns the name of each rule, which is the text of its heading. */
export function ruleNames(): Set<string | undefined> {
  return new Set<string | undefined>(policies.keys());
}

const sectionOf = (text: string): string | undefined =>
  text
    .split(/^### /m)[0]
    ?.split(/^## Blocking rules[ \t]*$/m)[1]
    ?.split(/^## /m)[0];

/**
 * The rules under "## Blocking rules" of the project file. An item in another
 * form is an error, because a skipped one would turn off a blocking rule.
 */
function listedRules(section: string): string[] {
  const items = section
    .split("\n")
    .filter((line) => /^\s*(?:[-*+`|]|\d+[.)])/.test(line));
  const names = items.map((item) => /^- `([^`]+)`$/.exec(item.trimEnd())?.[1]);
  const wrong = items.filter((_, index) => !names[index]);
  if (items.length === 0 || wrong.length > 0) {
    throw new Error(
      `${PROJECT_RULES_FILE}: write each blocking rule as "- \`rule-name\`"${wrong.length > 0 ? `, not as "${wrong.join('", "')}"` : ". The list is empty"}.`,
    );
  }
  return names.filter((name) => name !== undefined);
}

const runGit = (...args: string[]) =>
  spawnSync("git", args, { cwd: root, encoding: "utf8" });

/**
 * The text of a file on `main`. A branch must not choose the rules that block
 * its own review. In CI the checkout is `main` and can have no remote branch.
 */
function mergedText(name: string): string {
  const main = "refs/remotes/origin/main";
  if (runGit("rev-parse", "--verify", "--quiet", main).status !== 0) {
    return workingText(name);
  }
  const file = runGit("show", `${main}:${name}`);
  return file.status === 0 ? file.stdout : "";
}

/** The listed rules, which must all be rules of the same version. */
function blockingListOf(
  read: (name: string) => string,
  version: string,
): string[] | undefined {
  const text = read(PROJECT_RULES_FILE);
  const section = sectionOf(text);
  if (section === undefined) {
    return undefined;
  }
  const names = listedRules(section);
  const known = new Set(
    [...`${read(PROMPT_FILE)}\n${text}`.matchAll(RULE_HEADING)].map(
      (heading) => heading[1],
    ),
  );
  const unknown = names.filter((name) => !known.has(name));
  if (unknown.length > 0) {
    throw new Error(
      `${PROJECT_RULES_FILE} ${version}: "Blocking rules" lists ${unknown.join(", ")}, which the review does not have.`,
    );
  }
  return names;
}

function readBlockingRules(): Set<string | undefined> | undefined {
  // The list of the branch does not count yet, but an error in it shows here.
  blockingListOf(workingText, "of this branch");
  const merged = blockingListOf(mergedText, "on main");
  // The models read the rules of the branch, so they would miss this rule.
  const missing = merged?.filter((name) => !policies.has(name)) ?? [];
  if (missing.length > 0) {
    throw new Error(
      `The blocking rules on main need ${missing.join(", ")}, which this branch does not have. Merge main. To remove or rename a rule, first take it off the list on main in its own pull request.`,
    );
  }
  return merged && new Set([...merged, ...SENSITIVE_RULES]);
}

// Read on first use, after the local review fetched `main`.
let blocking: { rules: Set<string | undefined> | undefined } | undefined;
export const blockingRules = () =>
  (blocking ??= { rules: readBlockingRules() }).rules;

export const ruleBlocks = (rule: string | undefined): boolean =>
  rule === undefined || (blockingRules()?.has(rule) ?? true);

export const isBlocking = (issue: Issue): boolean =>
  kindOf(issue) === "F" && ruleBlocks(issue.rule);

/** What the models must know about the rules that do not block. */
export function blockingText(): string {
  const rules = blockingRules();
  return rules
    ? `Only findings of these rules fail the check in this project: ${[...rules].map((rule) => `\`${rule}\``).join(", ")}. Report the findings of each other rule in the same way. The project files them as follow-up work.\n\n`
    : "";
}

export const rulePermitsApproval = (rule: string | undefined): boolean =>
  rule !== undefined && policies.get(rule) === "maintainer-approval";

export const permitsApproval = (issue: Issue): boolean =>
  !isBlocking(issue) || rulePermitsApproval(issue.rule);

// The fields of an issue that stay the same while its status changes.
export const factsOf = ({
  id,
  rule,
  file,
  line,
  quote,
  explanation,
  models,
  commit,
  found,
  reopened,
  lineComment,
  head,
}: Issue) => ({
  id,
  rule,
  file,
  line,
  quote,
  explanation,
  models,
  commit,
  found,
  reopened,
  lineComment,
  head,
});

export const reviewIssues = (issues: Issue[]): Issue[] =>
  issues.map((issue) =>
    issue.status === "accepted" && !permitsApproval(issue)
      ? {
          ...factsOf(issue),
          status: "open",
          reason: "This rule requires a fix and does not permit acceptance.",
        }
      : issue,
  );
