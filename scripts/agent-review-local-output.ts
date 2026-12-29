import { existsSync } from "node:fs";
import path from "node:path";
import { root } from "./agent-review-constants.ts";
import { flatten } from "./agent-review-shared.ts";
import { isBlocking, policies } from "./agent-review-rules.ts";
import type { Issue } from "./agent-review-types.ts";
import { firstSentence, isOpenFollowUp } from "./agent-review-view.ts";

const TITLE_LIMIT = 100;

const shellQuote = (text: string): string =>
  `'${text.replaceAll("'", `'\\''`)}'`;

function titleOf(issue: Issue): string {
  const text = firstSentence(issue.explanation);
  return text.length > TITLE_LIMIT
    ? `${text.slice(0, TITLE_LIMIT - 3).trimEnd()}...`
    : text;
}

/**
 * The commands that file the issues in beads, for a person to accept. The
 * quote stays out, because it can have text of a file with sensitive data.
 */
function suggestedIssues(
  issues: Issue[],
  pull: number | null,
): string | undefined {
  if (issues.length === 0 || !existsSync(path.join(root, ".beads"))) {
    return undefined;
  }
  return [
    "These items do not block. Fix the ones that are quick. For the others, suggest these issues to the person, and create them only when the person agrees. Leave out an item that has an issue already.",
    ...issues.map((issue) => {
      const description = `${flatten(issue.explanation)} Found in ${issue.file}:${issue.line} by the agent review${issue.rule ? ` (${issue.rule})` : ""}${pull ? ` of pull request #${pull}` : ""}.`;
      return `  ${issue.id}: pnpm exec bd create --title=${shellQuote(titleOf(issue))} --description=${shellQuote(description)} --type=task --priority=3`;
    }),
  ].join("\n");
}

export function printIssue(issue: Issue): void {
  const resolution = isBlocking(issue)
    ? (policies.get(issue.rule ?? "") ?? "fix-required")
    : "nonblocking";
  console.log(
    [
      "",
      `${issue.id} ${issue.rule ?? "note"} (${resolution}) at ${issue.file}:${issue.line}`,
      `  Quote: ${issue.quote.replace(/\s+/g, " ").trim()}`,
      `  ${issue.explanation}`,
      `  Found by: ${issue.models.join(", ")}`,
    ].join("\n"),
  );
}

/** Shows the issues that do not block, and how to file them for later. */
export function printFollowUps(issues: Issue[], pull: number | null): void {
  const followUps = issues.filter(isOpenFollowUp);
  followUps.forEach(printIssue);
  const suggestion = suggestedIssues(followUps, pull);
  if (suggestion) {
    console.log(`\n${suggestion}`);
  }
}
