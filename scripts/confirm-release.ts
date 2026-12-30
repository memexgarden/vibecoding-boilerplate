// Waits until a person approves a release that was started by hand.
// `confirm-release.yml` runs it. The approval service belongs to the project:
// see `docs/agents/recipes/confirm-releases.md` for what it has to do.
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

export interface ReleaseRequest {
  repository: string;
  runId: string;
  runAttempt: number;
  workflow: string;
  startedBy: string;
  commit: string;
}

const POLL_MS = 5_000;
const TIME_LIMIT_MS = 10 * 60_000;
const REQUEST_LIMIT_MS = 20_000;

/** A failure whose text is safe in the public log of the run. */
export class RequestError extends Error {}

/** Asks until a person answered. Returns only when they approved. */
export async function waitForApproval({
  ask,
  now = Date.now,
  wait = (delay: number) => sleep(delay),
  log = console.log,
}: {
  ask: () => Promise<string>;
  now?: () => number;
  wait?: (delay: number) => Promise<unknown>;
  log?: (message: string) => void;
}): Promise<void> {
  const deadline = now() + TIME_LIMIT_MS;
  let last = "";
  for (;;) {
    let answer: string;
    try {
      answer = await ask();
    } catch (error) {
      // The service can restart, and one request can fail. Another error can
      // repeat a part of the response, so the log shows no more than this.
      answer = `No answer yet: ${error instanceof RequestError ? error.message : "The request failed"}`;
    }
    const late = now() >= deadline;
    if (answer !== last) {
      log(answer === "pending" ? "Waiting for the approval." : answer);
      last = answer;
    }
    if (answer === "approved" && !late) {
      return;
    }
    if (answer === "denied") {
      throw new Error("The release was denied.");
    }
    if (answer === "expired" || late) {
      throw new Error(`Nobody approved the release in time. ${last}`);
    }
    await wait(POLL_MS);
  }
}

/** Only an exact answer of the service counts. */
export function readAnswer(body: unknown): string {
  const answer =
    typeof body === "object" && body !== null && "answer" in body
      ? body.answer
      : undefined;
  if (
    answer !== "pending" &&
    answer !== "approved" &&
    answer !== "denied" &&
    answer !== "expired"
  ) {
    throw new RequestError("The approval service sent no known answer");
  }
  return answer;
}

/** Without an address, no release that was started by hand can go on. */
export function approvalUrl(value: string | undefined): URL {
  if (!value) {
    throw new Error(
      "Pass approval_url to confirm-release.yml. Without it nobody can approve this release.",
    );
  }
  const url = new URL(value);
  if (url.protocol !== "https:") {
    throw new Error("approval_url must start with https://");
  }
  return url;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

/** GitHub's token proves which repository, workflow, branch and run asks. */
async function idToken(audience: string): Promise<string> {
  const url = new URL(requireEnv("ACTIONS_ID_TOKEN_REQUEST_URL"));
  url.searchParams.set("audience", audience);
  const response = await fetch(url, {
    headers: {
      authorization: `Bearer ${requireEnv("ACTIONS_ID_TOKEN_REQUEST_TOKEN")}`,
    },
    signal: AbortSignal.timeout(REQUEST_LIMIT_MS),
  });
  if (!response.ok) {
    throw new RequestError(`GitHub sent no ID token (HTTP ${response.status})`);
  }
  const { value } = (await response.json()) as { value: string };
  return value;
}

async function main(): Promise<void> {
  const url = approvalUrl(process.env.RELEASE_APPROVAL_URL);
  const request: ReleaseRequest = {
    repository: requireEnv("GITHUB_REPOSITORY"),
    runId: requireEnv("GITHUB_RUN_ID"),
    runAttempt: Number(requireEnv("GITHUB_RUN_ATTEMPT")),
    workflow: requireEnv("GITHUB_WORKFLOW"),
    startedBy: requireEnv("GITHUB_TRIGGERING_ACTOR"),
    commit: requireEnv("GITHUB_SHA"),
  };
  await waitForApproval({
    ask: async () => {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${await idToken(url.origin)}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(request),
        redirect: "error",
        signal: AbortSignal.timeout(REQUEST_LIMIT_MS),
      });
      if (!response.ok) {
        throw new RequestError(
          `The approval service sent HTTP ${response.status}`,
        );
      }
      return readAnswer(await response.json());
    },
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await main();
  } catch (error) {
    console.error(
      `::error::${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
