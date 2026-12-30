// The size of a round of `pnpm run review:local`. A small fix after a review of
// both models gets one model and a shorter list of earlier issues. The changes
// that only one model read never grow past the limit, because the size counts
// from the last commit that both models read.
import { spawnSync } from "node:child_process";
import { reviewRoot } from "./agent-review-constants.ts";
import { generatedFiles } from "./agent-review-generated.ts";
import { MODEL_NAMES, type ModelName } from "./agent-review-local-models.ts";
import type { LocalState } from "./agent-review-local-state.ts";
import { scopeOf } from "./agent-review-prompt.ts";
import { isBlocking } from "./agent-review-rules.ts";
import { count } from "./agent-review-shared.ts";
import type {
  EarlierReview,
  Issue,
  ReviewEvent,
} from "./agent-review-types.ts";

export const SMALL_FIX = { lines: 100, files: 10 };

interface Round {
  models: readonly ModelName[];
  /** What the models get. A small round leaves out the unchecked issues. */
  earlier: EarlierReview | undefined;
  /** Open issues that this round does not check again. They stay open. */
  unchecked: Set<string>;
  /** The saved issues, when a fix of a small round needs both models again. */
  issues?: Issue[];
  /** The newest commit that both models read, when this round uses one. */
  bothRead?: LocalState["bothRead"];
}

/** The files and lines that change, without generated files. */
function changeSize(from: string, to: string) {
  const diff = spawnSync(
    "git",
    ["diff", "--numstat", "--no-renames", "-z", from, to],
    { cwd: reviewRoot(), encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  if (diff.status !== 0) {
    return undefined;
  }
  const changes = diff.stdout
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const [added = "", deleted = "", ...file] = entry.split("\t");
      return { file: file.join("\t"), added, deleted };
    });
  const generated = generatedFiles(changes.map(({ file }) => file));
  const read = changes.filter(({ file }) => !generated.has(file));
  // Git counts no lines of a binary file.
  const lines = read.reduce(
    (sum, { added, deleted }) =>
      sum + (Number(added) || 0) + (Number(deleted) || 0),
    0,
  );
  return { files: new Set(read.map(({ file }) => file)), lines };
}

/** The model that reported most of the open blocking findings, else Codex. */
function modelFor(blocking: Issue[]): ModelName {
  const reports = (name: string) =>
    blocking.filter((issue) => issue.models.includes(name)).length;
  return reports("Claude") > reports("Codex") ? "claude" : "codex";
}

export function planRound({
  earlier,
  saved,
  event,
}: {
  earlier: EarlierReview | undefined;
  saved: LocalState | undefined;
  event: ReviewEvent;
}): Round {
  const { review, ...read } = saved?.bothRead ?? {
    reviewed: earlier?.reviewed,
    base: earlier?.base,
    review: saved?.reviews.length ?? 0,
  };
  const bothRead = { ...read, review };
  const withFixes = (issues: Issue[]) =>
    issues.map((issue): Issue =>
      issue.status === "fixed" && (issue.fixedIn ?? 0) > review
        ? { ...issue, status: "open" }
        : issue,
    );
  // The model that skipped the small rounds reads their changes here too. The
  // diff since `bothRead` cannot show that a later commit reverts a fix of a
  // small round, so both models check these fixes again.
  const both: Round = {
    models: MODEL_NAMES,
    earlier: earlier && {
      ...earlier,
      ...(earlier.reviewed && read),
      issues: withFixes(earlier.issues),
    },
    unchecked: new Set(),
    ...(saved && { issues: withFixes(saved.issues) }),
  };
  if (!earlier?.reviewed || !bothRead.reviewed) {
    return both;
  }
  const scope = scopeOf(event, earlier, { local: true });
  const followUp =
    scope.textOnly ||
    (scope.from === earlier.reviewed && !scope.merged && !scope.rules);
  const size = followUp && changeSize(bothRead.reviewed, scope.head);
  if (
    !size ||
    size.lines > SMALL_FIX.lines ||
    size.files.size > SMALL_FIX.files
  ) {
    return both;
  }
  const open = earlier.issues.filter((issue) => issue.status === "open");
  const blocking = open.filter(isBlocking);
  const unchecked = new Set(
    open
      .filter((issue) => !isBlocking(issue) && !size.files.has(issue.file))
      .map((issue) => issue.id),
  );
  const model = modelFor(blocking);
  console.log(
    `A small follow-up: ${count(size.lines, "changed line")} in ${count(size.files.size, "file")} since both models read ${bothRead.reviewed.slice(0, 7)}. Only ${model === "claude" ? "Claude" : "Codex"} runs, and it checks ${open.length - unchecked.size} of ${count(open.length, "open issue")} again. Use --full for both models.`,
  );
  return {
    models: [model],
    earlier: {
      ...earlier,
      issues: earlier.issues.filter((issue) => !unchecked.has(issue.id)),
    },
    unchecked,
    bothRead,
  };
}
