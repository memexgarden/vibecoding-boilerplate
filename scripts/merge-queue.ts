// Puts the shipped pull request of this branch in the merge queue, and fails
// when it does not get there. `pnpm run pr:ship` and `pnpm run pr:push` run
// this step when enabled in `scripts/pr-ship.project.json`. `pnpm run pr:queue`
// runs it directly.
//
// GitHub never queues a pull request whose auto-merge a workflow requested
// with GITHUB_TOKEN. So this step makes the request with the login of `gh`,
// and also replaces the request of a workflow.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { callApi, errorMessage, readOne } from "./agent-review-shared.ts";
import type { PullRequest } from "./agent-review-types.ts";
import {
  github,
  openPull,
  publishedPull,
  pullsRoute,
  repository,
  type Pull,
} from "./pr-remote.ts";
import { hasSignOff } from "./queued-review.ts";
import { fail, git } from "./template-files.ts";

export const PR_SHIP_PROJECT_FILE = "scripts/pr-ship.project.json";

export interface PrShipProjectSettings {
  mergeQueue?: boolean;
}

export function loadPrShipProjectSettings(root: string): PrShipProjectSettings {
  const file = path.join(root, PR_SHIP_PROJECT_FILE);
  if (!existsSync(file)) {
    return {};
  }
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Invalid ${PR_SHIP_PROJECT_FILE}: root must be an object.`);
  }
  for (const [key, value] of Object.entries(
    parsed as Record<string, unknown>,
  )) {
    if (key !== "mergeQueue") {
      throw new Error(
        `Invalid ${PR_SHIP_PROJECT_FILE}: unknown field "${key}".`,
      );
    }
    if (typeof value !== "boolean") {
      throw new Error(
        `Invalid ${PR_SHIP_PROJECT_FILE}: mergeQueue must be a boolean.`,
      );
    }
  }
  const record = parsed as Record<string, unknown>;
  return record.mergeQueue !== undefined
    ? { mergeQueue: record.mergeQueue as boolean }
    : {};
}

export function shouldQueueOnShip(root: string): boolean {
  return loadPrShipProjectSettings(root).mergeQueue === true;
}

const POLL_MS = 5000;
// After a passed Draft CI, the checks of a ready PR take about a minute. After
// `--local` they take longer, so then the result is "waiting".
const ATTEMPTS = 60;

const queries = {
  read: `query($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) {
      viewerPermission
      pullRequest(number: $number) {
        id state isDraft headRefOid mergeStateStatus
        isMergeQueueEnabled isInMergeQueue
        autoMergeRequest { enabledBy { __typename } }
      }
    }
  }`,
  enqueue: `mutation($id: ID!, $head: GitObjectID!) {
    enqueuePullRequest(input: {pullRequestId: $id, expectedHeadOid: $head}) {
      mergeQueueEntry { position }
    }
  }`,
  request: `mutation($id: ID!, $head: GitObjectID!) {
    enablePullRequestAutoMerge(input: {pullRequestId: $id, expectedHeadOid: $head}) {
      clientMutationId
    }
  }`,
  withdraw: `mutation($id: ID!) {
    disablePullRequestAutoMerge(input: {pullRequestId: $id}) {
      clientMutationId
    }
  }`,
};

export interface QueueState {
  repository: {
    viewerPermission: string | null;
    pullRequest: {
      id: string;
      state: string;
      isDraft: boolean;
      headRefOid: string;
      mergeStateStatus: string;
      isMergeQueueEnabled: boolean;
      isInMergeQueue: boolean;
      autoMergeRequest: { enabledBy: { __typename: string } | null } | null;
    };
  };
}

export interface QueueResult {
  status: "done" | "waiting";
  message: string;
}

export interface QueueApi {
  read: () => QueueState;
  signedOff: (head: string) => boolean;
  write: (
    action: "enqueue" | "request" | "withdraw",
    variables: { id: string; head?: string },
  ) => void;
  wait: () => Promise<unknown>;
}

const CAN_MERGE = ["ADMIN", "MAINTAIN", "WRITE"];
const CHECKS_PASSED = ["CLEAN", "HAS_HOOKS", "UNSTABLE"];

const done = (message: string): QueueResult => ({ status: "done", message });

/** Throws when the pull request cannot get into the queue as it is. */
export async function enterMergeQueue({
  head,
  api,
  attempts = ATTEMPTS,
}: {
  head: string;
  api: QueueApi;
  attempts?: number;
}): Promise<QueueResult> {
  let reason = "";
  // The last known state: a person requested the merge, and GitHub adds the
  // pull request to the queue when its checks pass.
  let requested = false;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (attempt > 1) {
      await api.wait();
    }
    let repo: QueueState["repository"];
    try {
      repo = api.read().repository;
    } catch (error) {
      if (!requested) {
        reason = errorMessage(error);
      }
      continue;
    }
    const pull = repo.pullRequest;
    if (!pull.isMergeQueueEnabled) {
      return done(
        "The base branch has no merge queue, so nothing was requested.",
      );
    }
    if (!CAN_MERGE.includes(repo.viewerPermission ?? "")) {
      return done(
        "Your gh login cannot merge here. A maintainer adds the pull request to the merge queue.",
      );
    }
    if (pull.headRefOid !== head) {
      // GitHub can show the previous commit for some seconds after a push.
      reason = `GitHub shows ${pull.headRefOid}, not the pushed commit ${head}.`;
      continue;
    }
    if (pull.state === "MERGED") {
      return done("The pull request is merged.");
    }
    if (pull.state !== "OPEN" || pull.isDraft) {
      throw new Error("The pull request is closed or a draft.");
    }
    if (pull.isInMergeQueue) {
      return done("The pull request is in the merge queue.");
    }
    if (pull.mergeStateStatus === "DIRTY") {
      throw new Error("The pull request has a conflict with its base branch.");
    }
    requested = pull.autoMergeRequest?.enabledBy?.["__typename"] === "User";
    const passed = CHECKS_PASSED.includes(pull.mergeStateStatus);
    if (requested && !passed) {
      reason = "";
      continue;
    }
    // No write follows the last read, because nothing would confirm it.
    if (attempt === attempts) {
      continue;
    }
    // The queue does not verify the review of an entry that a person adds.
    let signedOff: boolean;
    try {
      signedOff = api.signedOff(head);
    } catch (error) {
      reason = errorMessage(error);
      continue;
    }
    if (!signedOff) {
      throw new Error(
        "No maintainer sign-off counts for this commit and merge base.",
      );
    }
    try {
      if (passed) {
        api.write("enqueue", { id: pull.id, head });
        reason = "GitHub accepted the entry, but does not show it.";
      } else {
        if (pull.autoMergeRequest) {
          api.write("withdraw", { id: pull.id });
        }
        api.write("request", { id: pull.id, head });
        reason = "";
      }
    } catch (error) {
      // The state can change between the read and the write. Read it again.
      reason = errorMessage(error);
    }
  }
  if (requested && !reason) {
    return {
      status: "waiting",
      message:
        "The merge is requested. GitHub adds the pull request to the queue after its required checks and approvals pass.",
    };
  }
  throw new Error(reason || "The required checks have not all passed.");
}

function graphql<Data>(query: string, variables: object) {
  const response = callApi<{ data?: Data; errors?: unknown[] }>({
    method: "POST",
    route: "graphql",
    body: { query, variables },
  });
  if (!response?.data || response.errors?.length) {
    throw new Error(
      `GitHub refused the request: ${JSON.stringify(response?.errors)}`,
    );
  }
  return response.data;
}

function githubApi(number: number, pollMs: number): QueueApi {
  const { owner, name } = repository();
  return {
    read: () => graphql<QueueState>(queries.read, { owner, name, number }),
    signedOff: (head) => {
      const pull = readOne<PullRequest>(
        `repos/${owner}/${name}/pulls/${number}`,
      );
      if (pull.head.sha !== head) {
        throw new Error(`GitHub shows ${pull.head.sha}, not ${head}.`);
      }
      const { value } = readOne<{ value: string }>(
        `repos/${owner}/${name}/actions/variables/TEMPLATE_MAINTAINERS`,
      );
      return hasSignOff(`${owner}/${name}`, pull, {
        ...process.env,
        TEMPLATE_MAINTAINERS: value,
      });
    },
    write: (action, variables) => void graphql(queries[action], variables),
    wait: () => sleep(pollMs),
  };
}

/** Whether GitHub merged this commit already, so no open pull request is left. */
function isMerged(root: string, commit?: string) {
  const [pull] = github<(Pull & { merged_at: string | null })[]>(
    pullsRoute("closed"),
  );
  const head = commit ?? git({ root, args: ["rev-parse", "HEAD"] }).stdout;
  return Boolean(pull?.merged_at) && pull?.head.sha === head;
}

/** `shippedHead` is the commit that the shipping command verified. */
export async function queueShippedPull(shippedHead?: string) {
  const root = process.cwd();
  const open = openPull();
  if (!open && isMerged(root, shippedHead)) {
    console.log("The pull request is merged.");
    return;
  }
  const pull = open ?? publishedPull();
  const branch = git({ root, args: ["branch", "--show-current"] }).stdout;
  // The pushed commit. A later local commit is not part of the pull request.
  const [head = ""] = git({
    root,
    args: ["ls-remote", "origin", `refs/heads/${branch}`],
  }).stdout.split("\t");
  if (!head) {
    fail(
      `NOT IN THE MERGE QUEUE: ${pull.html_url} will not merge. The branch ${branch} is not on origin.\nPush it first, then run pnpm run pr:queue.`,
    );
  }
  if (shippedHead && head !== shippedHead) {
    fail(
      `NOT IN THE MERGE QUEUE: ${pull.html_url} will not merge. origin/${branch} is at ${head}, not at the shipped commit ${shippedHead}.\nCheck which commit you want to merge, then ship it.`,
    );
  }
  const pollMs = Number(process.env.PR_QUEUE_POLL_MS ?? POLL_MS);
  const attempts = Number(process.env.PR_QUEUE_ATTEMPTS ?? ATTEMPTS);
  console.log("Waiting until the pull request is in the merge queue.");
  let result: QueueResult;
  try {
    result = await enterMergeQueue({
      head,
      api: githubApi(pull.number, pollMs),
      attempts,
    });
  } catch (error) {
    fail(
      `NOT IN THE MERGE QUEUE: ${pull.html_url} will not merge. ${errorMessage(error)}\nCorrect the cause, then run pnpm run pr:queue.`,
    );
  }
  if (result.status === "waiting") {
    console.log(
      `NOT YET IN THE MERGE QUEUE: ${pull.html_url}. ${result.message}\nCheck for failed or running checks and missing approvals, then confirm it with pnpm run pr:queue.`,
    );
    process.exit(3);
  }
  console.log(result.message);
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  await queueShippedPull();
}
