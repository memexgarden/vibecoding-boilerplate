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

const projectText = (): string => {
  const file = path.join(root, PROJECT_RULES_FILE);
  return existsSync(file) ? readFileSync(file, "utf8") : "";
};

/** Returns the project file from its first rule heading to its end. */
export function projectRules(): string {
  const text = projectText();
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

/**
 * The rules that the project file lists under "## Blocking rules", before its
 * first rule. Without the section, each rule blocks. A name that is not a rule
 * is an error, because a typing error would turn off a blocking rule.
 */
function blockingRules(): Set<string> | undefined {
  const section = projectText()
    .split(/^### /m)[0]
    ?.split(/^## Blocking rules[ \t]*$/m)[1]
    ?.split(/^## /m)[0];
  if (section === undefined) {
    return undefined;
  }
  const listed = [...section.matchAll(/^- `([^`]+)`/gm)].map(
    ([, name]) => name ?? "",
  );
  const unknown = listed.filter((name) => !policies.has(name));
  if (listed.length === 0 || unknown.length > 0) {
    throw new Error(
      `${PROJECT_RULES_FILE}: "Blocking rules" ${unknown.length > 0 ? `lists ${unknown.join(", ")}, which the review does not have` : "lists no rule"}. Give one \`rule-name\` in each list item.`,
    );
  }
  return new Set(
    [...listed, ...SENSITIVE_RULES].filter((name) => name !== undefined),
  );
}

const blocking = blockingRules();

/** False when the project reports the findings of the rule but lets them pass. */
export const ruleBlocks = (rule: string | undefined): boolean =>
  rule === undefined || blocking === undefined || blocking.has(rule);

/** False for a note, and for a finding of a rule that does not block. */
export const isBlocking = (issue: Issue): boolean =>
  kindOf(issue) === "F" && ruleBlocks(issue.rule);

/** What the models must know about the rules that do not block. */
export const blockingText = (): string =>
  blocking === undefined
    ? ""
    : `Only findings of these rules fail the check in this project: ${[...blocking].map((rule) => `\`${rule}\``).join(", ")}. Report the findings of each other rule in the same way. The project files them as follow-up work.\n\n`;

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
