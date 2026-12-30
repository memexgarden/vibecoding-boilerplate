import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { approvalUrl, readAnswer, waitForApproval } from "./confirm-release.ts";

// @reads .github/workflows

const CONFIRM = "./.github/workflows/confirm-release.yml";
const folder = new URL("../.github/workflows/", import.meta.url);
const readWorkflow = (name: string) =>
  readFileSync(new URL(name, folder), "utf8");

/** The text of each job. Prettier formats the workflows, so the indentation is fixed. */
function jobsOf(workflow: string): Map<string, string> {
  const [, jobs = ""] = workflow.split(/^jobs:\n/m);
  return new Map(
    jobs
      .split(/^(?= {2}[\w-]+:\n)/m)
      .map((text) => [/^ {2}([\w-]+):\n/.exec(text)?.[1], text] as const)
      .filter((entry): entry is [string, string] => entry[0] !== undefined),
  );
}

/** The jobs in `needs: a`, `needs: [a, b]` or a list over several lines. */
function needsOf(job: string): string[] {
  const [, needs = ""] = /^ {4}needs:((?: .*)?(?:\n {6}.*)*)/m.exec(job) ?? [];
  return needs.match(/[\w-]*\w[\w-]*/g) ?? [];
}

/** What is wrong with a workflow that asks for an approval. */
function problems(workflow: string): string[] {
  const jobs = jobsOf(workflow);
  const confirm = [...jobs].find(([, text]) =>
    text.includes(`\n    uses: ${CONFIRM}\n`),
  )?.[0];
  if (!confirm) {
    return [];
  }
  const waits = (id: string): boolean => {
    const needs = needsOf(jobs.get(id) ?? "");
    return needs.includes(confirm) || needs.some(waits);
  };
  const found = /^ {4}if:/m.test(jobs.get(confirm)!)
    ? [`${confirm} has a condition`]
    : [];
  for (const [id, text] of jobs) {
    if (id === confirm) {
      continue;
    }
    if (!waits(id)) {
      found.push(`${id} does not wait for ${confirm}`);
    }
    const [, steps] = text.split(/^ {4}steps:\n/m);
    const first = steps?.split(/^(?= {6}- )/m).find((step) => step.trim());
    if (
      first !== undefined &&
      !(first.includes("github.run_attempt > 1") && first.includes("exit 1"))
    ) {
      found.push(`${id} does not refuse a second attempt first`);
    }
  }
  return found;
}

test("each workflow that asks for an approval asks before every other job", () => {
  for (const name of readdirSync(folder).filter((file) =>
    /\.ya?ml$/.test(file),
  )) {
    assert.deepEqual(problems(readWorkflow(name)), [], name);
  }
});

const REFUSE = `    steps:
      - name: Refuse a second attempt
        if: \${{ github.run_attempt > 1 }}
        run: exit 1
      - run: work
`;

test("a job that can skip the approval is found", () => {
  assert.deepEqual(
    problems(`on:
  workflow_dispatch:

jobs:
  confirm:
    uses: ${CONFIRM}
    permissions:
      id-token: write

  build:
    needs: confirm
${REFUSE}
  check:
    needs:
      - build
${REFUSE}
  publish:
    needs: [build, check]
${REFUSE}`),
    [],
  );
  assert.deepEqual(
    problems(`on:
  workflow_dispatch:

jobs:
  confirm:
    if: inputs.ask
    uses: ${CONFIRM}

  build:
${REFUSE}
  publish:
    needs: confirm
    steps:
      - run: publish
`),
    [
      "confirm has a condition",
      "build does not wait for confirm",
      "publish does not refuse a second attempt first",
    ],
  );
});

test("the workflow is off by itself and only GitHub Actions passes without a person", () => {
  const workflow = readWorkflow("confirm-release.yml");
  assert.match(workflow, /^on:\n {2}workflow_call:\n\n/m);
  assert.match(
    workflow,
    /AUTOMATIC: \$\{\{ github\.event_name == 'schedule' \|\| github\.triggering_actor == 'github-actions\[bot\]' \}\}/,
  );
  const steps = jobsOf(workflow)
    .get("confirm")!
    .split(/^(?= {6}- )/m);
  const ask = steps.at(-1)!;
  assert.match(ask, /if: \$\{\{ env\.AUTOMATIC != 'true' \}\}/);
  assert.match(ask, /run: node scripts\/confirm-release\.ts/);
});

async function answers(...list: (string | Error)[]) {
  let time = 0;
  let asked = 0;
  const log: string[] = [];
  await waitForApproval({
    ask: async () => {
      const answer = list[Math.min(asked, list.length - 1)]!;
      asked += 1;
      if (answer instanceof Error) {
        throw answer;
      }
      return answer;
    },
    now: () => time,
    wait: async (delay) => {
      time += delay;
    },
    log: (message) => log.push(message),
  });
  return { asked, log };
}

test("waits for the approval, also when one request fails", async () => {
  assert.deepEqual(
    await answers("pending", new Error("HTTP 502"), "pending", "approved"),
    {
      asked: 4,
      log: [
        "Waiting for the approval.",
        "No answer yet: HTTP 502",
        "Waiting for the approval.",
        "approved",
      ],
    },
  );
});

test("everything except an approval stops the release", async () => {
  await assert.rejects(answers("pending", "denied"), /denied/);
  await assert.rejects(answers("pending", "expired"), /in time/);
  await assert.rejects(answers("pending"), /in time/);
  await assert.rejects(answers(new Error("HTTP 403")), /in time.*HTTP 403/);
  for (const body of [
    undefined,
    null,
    {},
    { answer: true },
    { answer: "yes" },
  ]) {
    assert.throws(() => readAnswer(body), /no known answer/);
  }
  assert.equal(readAnswer({ answer: "approved" }), "approved");
});

test("a missing or open address stops the release", () => {
  assert.throws(() => approvalUrl(""), /RELEASE_APPROVAL_URL/);
  assert.throws(() => approvalUrl("http://example.com"), /https/);
  assert.equal(
    approvalUrl("https://example.com/releases").origin,
    "https://example.com",
  );
});
