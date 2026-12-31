// `pnpm run review:local` runs the review of the "Agent review" workflow on
// this machine, for the current branch. It uses the prompt, the schema, the
// models, and the judging code of CI, and it posts nothing to GitHub. CI stays
// the final check. `pnpm run pr:ship` can sign off a pass, so that CI skips
// the models for that head. With `--pr <number>` it reviews that pull request,
// also from a fork, in a separate directory, and writes one summary to share.
// docs/agents/agent-review.md describes it.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { SENSITIVE_RULES } from "./agent-review-constants.ts";
import { modelResult, sameFinding } from "./agent-review-findings.ts";
import { generatedFiles } from "./agent-review-generated.ts";
import { judgeReview } from "./agent-review-judge.ts";
import { ciApprovalState } from "./agent-review-local-approvals.ts";
import {
  pullTextHash,
  type LocalReviewResult,
} from "./agent-review-local-pass.ts";
import {
  keepOutputs,
  reviewInputs,
  runModels,
  savedOutputsFile,
  startState,
  workflowSettings,
} from "./agent-review-local-models.ts";
import {
  approvedOf,
  localStateFile,
  readLocalState,
  readsBody,
  textChangedSince,
  writeLocalState,
  type LocalState,
} from "./agent-review-local-state.ts";
import { printFollowUps, printIssue } from "./agent-review-local-output.ts";
import { planRound } from "./agent-review-local-round.ts";
import { Refusal } from "./agent-review-maintainer.ts";
import {
  changeOf,
  checkOutPull,
  pullStateName,
  readOpenPull,
  type PullCheckout,
} from "./agent-review-pull.ts";
import {
  blockingRules,
  permitsApproval,
  reviewIssues,
  ruleBlocks,
  rulePermitsApproval,
} from "./agent-review-rules.ts";
import { scriptFindings } from "./agent-review-script-findings.ts";
import { shareBody, writeShareFile } from "./agent-review-share.ts";
import {
  count,
  git,
  pack,
  rangeOf,
  readPages,
  repositoryName,
} from "./agent-review-shared.ts";
import { syncedTemplateFiles } from "./agent-review-template.ts";
import type {
  ApprovedFinding,
  EarlierReview,
  Issue,
  Range,
  ReviewEvent,
  ReviewRecord,
  ReviewState,
} from "./agent-review-types.ts";
import { isOpen, isOpenFinding, isOpenFollowUp } from "./agent-review-view.ts";

interface BranchPull {
  number: number;
  title: string;
  body: string | null;
  base: { ref: string };
  user: { login: string };
}

function writePassResult({
  head,
  base,
  pull,
  text,
  issues,
}: {
  head: string;
  base: string;
  pull: number | null;
  text: string | null;
  issues: Issue[];
}): void {
  const resultFile = process.env.AGENT_REVIEW_RESULT;
  if (!resultFile) {
    return;
  }
  const approved = approvedOf(issues);
  const result: LocalReviewResult = {
    head,
    base,
    pull,
    text,
    ...(approved.length > 0 && { approved }),
  };
  writeFileSync(resultFile, JSON.stringify(result));
}

/**
 * The saved issues, with the current approvals, when the saved review read
 * this head and merge base. A pass has no open blocking finding. A review
 * with a result of each model gives open findings, because the models would read
 * the same input again.
 */
function reusableIssues({
  full,
  saved,
  head,
  range,
  pull,
  text,
  approvedFindings,
}: {
  full: boolean;
  saved: LocalState | undefined;
  head: string;
  range: Range;
  pull: number | null;
  text: string | null;
  approvedFindings: ApprovedFinding[];
}): { issues: Issue[]; open: boolean } | undefined {
  if (
    full ||
    !saved ||
    saved.reviewed !== head ||
    saved.base !== range.base ||
    saved.pull !== pull ||
    (saved.text !== text &&
      (!saved.complete ||
        !saved.text ||
        !text ||
        saved.issues.some(isOpenFinding)))
  ) {
    return undefined;
  }
  const latestReview = saved.reviews.at(-1)?.number ?? 1;
  const updated = saved.issues.map((issue): Issue => {
    if (issue.status !== "open" || !permitsApproval(issue)) {
      return issue;
    }
    const matched = approvedFindings.find(
      (approval) =>
        approval.rule === issue.rule && sameFinding(issue, approval),
    );
    return matched
      ? {
          ...issue,
          status: "accepted",
          acceptedBy: matched.login,
          acceptedIn: latestReview,
        }
      : issue;
  });
  if (updated.some(isOpenFinding)) {
    return saved.complete === true
      ? { issues: updated, open: true }
      : undefined;
  }
  const scripts = scriptFindings(range);
  const generated = generatedFiles(scripts.map((finding) => finding.file));
  const synced = syncedTemplateFiles(range);
  const activeScripts = scripts.filter(
    (finding) =>
      SENSITIVE_RULES.has(finding.rule) ||
      (!generated.has(finding.file) && !synced.has(finding.file)),
  );
  const uncoveredScript = activeScripts.some(
    (finding) =>
      ruleBlocks(finding.rule) &&
      (!rulePermitsApproval(finding.rule) ||
        !approvedFindings.some(
          (approval) =>
            approval.rule === finding.rule && sameFinding(finding, approval),
        )),
  );
  return uncoveredScript ? undefined : { issues: updated, open: false };
}

interface Arguments {
  base?: string | undefined;
  full: boolean;
  pr?: number | undefined;
}

const USAGE = `Usage: pnpm run review:local [--full]
       pnpm run review:local --pr <number> [--full]
       pnpm run review:local --base <commit>`;

function parseArguments(args: string[]): Arguments {
  const full = args.at(-1) === "--full";
  const [option, value, ...rest] = full ? args.slice(0, -1) : args;
  if (option === undefined) {
    return { full };
  }
  if (option === "--base" && value && rest.length === 0 && !full) {
    return { full, base: value };
  }
  if (option === "--pr" && /^[1-9]\d*$/.test(value ?? "") && !rest.length) {
    return { full, pr: Number(value) };
  }
  throw new Refusal(USAGE);
}

/** The branch of the checkout, whose committed head the review reads. */
function currentBranch(): string {
  if (git("status", "--porcelain", "--", ".", ":!.agent-review") !== "") {
    throw new Refusal(
      "The working tree has changes. The review reads the committed head, so commit first.",
    );
  }
  const branch = git("rev-parse", "--abbrev-ref", "HEAD");
  if (branch === "HEAD") {
    throw new Refusal("The checkout has no branch. Switch to a branch first.");
  }
  return branch;
}

function branchPull(
  repository: string,
  branch: string,
): BranchPull | undefined {
  const owner = repository.split("/")[0] ?? "";
  const [pull] = readPages<BranchPull[]>(
    `repos/${repository}/pulls?head=${owner}:${encodeURIComponent(branch)}&state=open`,
  ).flat();
  if (!pull) {
    console.log(
      "No open pull request has this branch, so the review cannot check the rules about the description until a pull request exists.",
    );
  }
  return pull;
}

/**
 * Reviews a pull request by its number. The review posts nothing. A changed
 * pull request makes the result stale, so it then gives no summary.
 */
async function reviewPull(number: number, full: boolean): Promise<number> {
  const repository = repositoryName();
  const file = localStateFile(pullStateName(number));
  const contribution = checkOutPull(repository, number);
  // Only a review of the current branch gives a result to `pr:ready`.
  delete process.env.AGENT_REVIEW_RESULT;
  try {
    process.env.AGENT_REVIEW_CHECKOUT = contribution.directory;
    const code = await review({ full, repository, contribution, file });
    if (code === 2) {
      return code;
    }
    const change = changeOf(
      contribution.pull,
      readOpenPull(repository, number),
    );
    if (change) {
      throw new Refusal(
        `Pull request ${number} changed during the review: ${change}. The result does not count. Run the command again.`,
      );
    }
    const state = readLocalState(file);
    if (!state) {
      throw new Error("The review saved no result.");
    }
    const summary = writeShareFile(
      file,
      shareBody({ repository, pull: contribution.pull, state }),
    );
    console.log(
      [
        "",
        `Nothing was posted. Edit the summary, and post it yourself:`,
        `  ${summary}`,
        `  gh pr comment ${number} --repo ${repository} --body-file '${summary}'`,
        ...(code === 0
          ? [
              `After a person reviewed the changes, sign off this head with: pnpm run review:sign-off --pr ${number}`,
            ]
          : []),
      ].join("\n"),
    );
    return code;
  } finally {
    delete process.env.AGENT_REVIEW_CHECKOUT;
    rmSync(contribution.directory, { recursive: true, force: true });
  }
}

function reviewBranch({ base, full }: Arguments): Promise<number> {
  const branch = currentBranch();
  return review({
    full,
    localBase: base,
    repository: base ? "local/project" : repositoryName(),
    branch,
    file: localStateFile(base ? `local/${branch}` : branch),
  });
}

async function review({
  full,
  localBase,
  repository,
  branch,
  contribution,
  file,
}: {
  full: boolean;
  localBase?: string | undefined;
  repository: string;
  branch?: string;
  contribution?: PullCheckout;
  file: string;
}): Promise<number> {
  const pull =
    contribution?.pull ??
    (branch && !localBase ? branchPull(repository, branch) : undefined);
  const title = pull?.title ?? git("log", "-1", "--format=%s");
  const body = pull?.body ?? "";
  const baseRef = pull?.base.ref ?? "main";
  if (!localBase && !contribution) {
    git("fetch", "origin", baseRef);
  }
  const baseSha =
    contribution?.base ??
    git(
      "rev-parse",
      "--verify",
      "--end-of-options",
      localBase ?? `origin/${baseRef}`,
    );
  const head = git("rev-parse", "HEAD");
  const currentPull = pull?.number ?? null;
  const currentText = pull ? pullTextHash({ title, body }) : null;

  const event: ReviewEvent = {
    action: "synchronize",
    repository: { full_name: repository },
    pull_request: {
      number: pull?.number ?? 0,
      title,
      body,
      draft: false,
      user: { login: pull?.user.login ?? "" },
      labels: [],
      base: { sha: baseSha },
      head: { sha: head },
    },
  };
  const range = rangeOf(event);
  const outputsFile = savedOutputsFile(file);
  const { saved, outputs: savedOutputs } = startState({
    stateFile: file,
    outputsFile,
    full,
  });
  const { accepted: ciApproved, cleared: ciCleared } = ciApprovalState({
    repository,
    pull,
  });
  const isClearedInCi = (issue: Issue): boolean =>
    ciCleared.some(
      (cleared) => cleared.rule === issue.rule && sameFinding(issue, cleared),
    );
  // A saved pass must not skip an error in the list of blocking rules.
  blockingRules();
  // The rules on `main` can block a finding that a maintainer accepted before.
  const effectiveSaved = saved && {
    ...saved,
    issues: reviewIssues(saved.issues).map((issue): Issue =>
      issue.status === "accepted" && isClearedInCi(issue)
        ? {
            ...issue,
            status: "open",
            acceptedBy: undefined,
            acceptedIn: undefined,
          }
        : issue,
    ),
  };
  const localApproved: ApprovedFinding[] = (effectiveSaved?.issues ?? [])
    .filter(
      (issue) =>
        issue.status === "accepted" &&
        issue.rule !== undefined &&
        permitsApproval(issue),
    )
    .map((issue) => ({
      rule: issue.rule!,
      file: issue.file,
      quote: issue.quote,
      login: issue.acceptedBy,
    }));
  const approvedFindings = [...localApproved, ...ciApproved];

  // Saved outputs mean that the last run had a failed model and that the
  // state is the one before it, so that state cannot stand for this head.
  const edited = effectiveSaved?.text !== currentText;
  const external =
    contribution && contribution.pull.head.repo?.full_name !== repository;
  const reused =
    savedOutputs || (edited && (external || readsBody(body)))
      ? undefined
      : reusableIssues({
          full,
          saved: effectiveSaved,
          head,
          range,
          pull: currentPull,
          text: currentText,
          approvedFindings,
        });
  if (reused?.open) {
    writeLocalState(file, { ...effectiveSaved!, issues: reused.issues });
    const open = reused.issues.filter(isOpen);
    console.log("\nResult of the local review");
    open.filter(isOpenFinding).forEach(printIssue);
    printFollowUps(open, currentPull);
    console.log(
      `\nThe local review already checked ${head.slice(0, 7)} with the same merge base, title and description, so the models did not run again. ${count(open.filter(isOpenFinding).length, "open finding")}. Approve them with \`pnpm run review:approve${contribution ? ` --local --pr ${contribution.pull.number}` : ""} <IDs>\`, or start a new review with a new commit, another title or description, or \`--full\`.`,
    );
    return 1;
  }
  if (reused) {
    if (edited && !title.trim()) {
      throw new Error("Supply a nonempty pull request title.");
    }
    if (edited || reused.issues !== saved?.issues) {
      writeLocalState(file, {
        ...effectiveSaved!,
        text: currentText,
        issues: reused.issues,
      });
    }
    const approved = approvedOf(reused.issues);
    printFollowUps(reused.issues, currentPull);
    console.log(
      `The local review already checked ${head.slice(0, 7)}, and no ${reused.issues.some((issue) => isOpenFollowUp(issue) && issue.rule) ? "blocking " : ""}finding is open${approved.length > 0 ? ` (${count(approved.length, "accepted finding")})` : ""}.`,
    );
    writePassResult({
      head,
      base: range.base,
      pull: currentPull,
      text: currentText,
      issues: reused.issues,
    });
    return 0;
  }

  const accepted = new Map<string, string | undefined>();
  for (const issue of effectiveSaved?.issues ?? []) {
    if (issue.status === "accepted" && permitsApproval(issue)) {
      accepted.set(issue.id, issue.acceptedBy);
    } else if (permitsApproval(issue)) {
      const matched = ciApproved.find(
        (approval) =>
          approval.rule === issue.rule && sameFinding(issue, approval),
      );
      if (matched) {
        accepted.set(issue.id, matched.login);
      }
    }
  }
  const earlierIssues = (effectiveSaved?.issues ?? []).map((issue): Issue =>
    issue.status === "open" && accepted.has(issue.id)
      ? { ...issue, status: "accepted", acceptedBy: accepted.get(issue.id) }
      : issue,
  );
  const lastReview: EarlierReview | undefined = effectiveSaved && {
    head: effectiveSaved.head,
    comment: 0,
    master: false,
    issues: earlierIssues,
    // Without `reviewed` and `base`, `scopeOf()` reads each change.
    reviewed: full ? undefined : effectiveSaved.reviewed,
    base: full ? undefined : effectiveSaved.base,
    textChanged: textChangedSince({
      saved: effectiveSaved,
      full,
      head,
      base: range.base,
      pull: currentPull,
      text: currentText,
    }),
  };
  const { earlier, ...round } = planRound({
    earlier: lastReview,
    saved: effectiveSaved,
    event,
  });
  const settings = localBase
    ? {
        CLAUDE_MODEL: "opus",
        CLAUDE_EFFORT: "high",
        CODEX_MODEL: "gpt-6.3-astra",
        CODEX_EFFORT: "high",
      }
    : workflowSettings();
  if (full) {
    console.log("A full review, because --full was given.");
  }

  const directory = mkdtempSync(path.join(os.tmpdir(), "agent-review-local-"));
  const eventFile = path.join(directory, "event.json");
  writeFileSync(eventFile, JSON.stringify(event));
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    ...settings,
    AGENT_REVIEW_LOCAL: "1",
    GITHUB_EVENT_PATH: eventFile,
    EARLIER_REVIEW: earlier ? pack(earlier) : "",
  };
  const inputs = reviewInputs({ settings, event, range, earlier, full });
  const runs = await runModels({
    names: round.models,
    directory,
    environment,
    inputs,
    saved: savedOutputs,
  });
  const labels = {
    claude: {
      name: "Claude",
      model: `${settings.CLAUDE_MODEL}, ${settings.CLAUDE_EFFORT}`,
    },
    codex: {
      name: "Codex",
      model: `${settings.CODEX_MODEL}, ${settings.CODEX_EFFORT}`,
    },
  };
  const models = round.models.map((name) =>
    modelResult({
      ...labels[name],
      job: JSON.stringify({
        result: runs[name]?.code === 0 ? "success" : "failure",
        outputs: runs[name]?.outputs ?? {},
      }),
    }),
  );

  const state: ReviewState = {
    issues: round.issues ?? saved?.issues ?? [],
    reviews: saved?.reviews ?? [],
  };
  const number = state.reviews.length + 1;
  const { issues, changes, blockers, read, scope } = judgeReview({
    models,
    range,
    earlier,
    state,
    accepted,
    approvedFindings,
    unchecked: round.unchecked,
    review: number,
    head,
    event,
    local: true,
  });
  const record: ReviewRecord = {
    number,
    head,
    from: scope.from === scope.base ? undefined : scope.from,
    added: changes.added.length,
    addressed: changes.fixed.length + changes.accepted.length,
    open: issues.filter(isOpen).length,
    failed: models.filter((model) => model.state === "failed").length,
  };
  const failed = models.filter((model) => model.state === "failed");
  const next: LocalState = {
    head,
    base: read.base,
    reviewed: read.reviewed,
    // A failed round of both models read nothing new.
    bothRead:
      round.bothRead ?? (failed.length > 0 ? saved?.bothRead : undefined),
    pull: failed.length === 0 ? currentPull : saved?.pull,
    text: failed.length === 0 ? currentText : saved?.text,
    complete: models.every((model) => model.state === "ok"),
    issues,
    reviews: [...state.reviews, record],
  };
  writeLocalState(file, next);
  keepOutputs({
    outputsFile,
    stateFile: file,
    before: saved,
    full,
    inputs,
    runs,
  });

  const openFindings = issues.filter(isOpenFinding);
  const followUps = issues.filter(isOpenFollowUp);
  const advisory = followUps.filter((issue) => issue.rule).length;
  console.log("\nResult of the local review");
  for (const model of failed) {
    console.log(`\n${model.name} failed: ${model.message}`);
  }
  openFindings.forEach(printIssue);
  printFollowUps(issues, currentPull);
  for (const issue of changes.fixed) {
    console.log(`\n${issue.id} is fixed: ${issue.reason}`);
  }
  for (const issue of changes.accepted) {
    console.log(`\n${issue.id} is accepted by ${issue.acceptedBy}.`);
  }
  console.log(
    `\n${openFindings.length} open findings, ${followUps.length - advisory} open notes, ${advisory > 0 ? `${count(advisory, "nonblocking finding")}, ` : ""}${changes.fixed.length} fixed issues. ${scope.textOnly ? "The models checked only the rules that read the title and the description." : `The models looked for new problems in ${scope.from === scope.base ? "each change" : `the changes after ${scope.from}`}.`}`,
  );
  // A failed model did not read the changes, so a result with no finding
  // is not a pass.
  if (failed.length > 0) {
    return 2;
  }
  if (blockers > 0) {
    return 1;
  }
  // `pnpm run pr:ready` asks for the result. A sign-off needs a result of
  // each model, and the description that this run checked.
  if (models.every((model) => model.state === "ok")) {
    writePassResult({
      head,
      base: range.base,
      pull: currentPull,
      text: currentText,
      issues,
    });
  }
  return 0;
}

try {
  const { pr, ...options } = parseArguments(
    process.argv.slice(2).filter((argument) => argument !== "--"),
  );
  process.exitCode = await (pr === undefined
    ? reviewBranch(options)
    : reviewPull(pr, options.full));
} catch (error) {
  console.log(
    error instanceof Refusal
      ? error.message
      : `The local review stopped: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 2;
}
