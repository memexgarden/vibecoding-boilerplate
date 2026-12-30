import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  enterMergeQueue,
  loadPrShipProjectSettings,
  PR_SHIP_PROJECT_FILE,
  shouldQueueOnShip,
  type QueueState,
} from "./merge-queue.ts";

const head = "17ef62621bd869c1de612cf253e57ff4284ce3c8";
const byWorkflow = { enabledBy: { __typename: "Bot" } };
const byPerson = { enabledBy: { __typename: "User" } };
type Pull = QueueState["repository"]["pullRequest"];
const blocked: Pull = {
  id: "PR_42",
  state: "OPEN",
  isDraft: false,
  headRefOid: head,
  mergeStateStatus: "BLOCKED",
  isMergeQueueEnabled: true,
  isInMergeQueue: false,
  autoMergeRequest: null,
};

// Each poll gives the next state, and the last one repeats.
function github(
  polls: (Partial<Pull> | Error)[],
  {
    signed = true,
    permission = "ADMIN",
    refuse = [],
  }: {
    signed?: boolean;
    permission?: string;
    refuse?: string[];
  } = {},
) {
  const writes: string[] = [];
  let poll = 0;
  const api = {
    read: (): QueueState => {
      const next = polls[Math.min(poll, polls.length - 1)]!;
      poll += 1;
      if (next instanceof Error) {
        throw next;
      }
      return {
        repository: {
          viewerPermission: permission,
          pullRequest: { ...blocked, ...next },
        },
      };
    },
    signedOff: () => signed,
    write: (action: string, variables: { head?: string }) => {
      assert.equal(variables.head, action === "withdraw" ? undefined : head);
      writes.push(action);
      if (refuse.includes(action)) {
        throw new Error(`GitHub refused ${action}`);
      }
    },
    wait: () => Promise.resolve(),
  };
  return { writes, ship: () => enterMergeQueue({ head, api, attempts: 4 }) };
}

test("the request of a workflow is replaced, and the PR is queued when its checks pass", async () => {
  const { writes, ship } = github([
    { autoMergeRequest: byWorkflow },
    { autoMergeRequest: byPerson },
    { autoMergeRequest: byPerson, mergeStateStatus: "CLEAN" },
    { isInMergeQueue: true },
  ]);
  assert.match((await ship()).message, /is in the merge queue/);
  assert.deepEqual(writes, ["withdraw", "request", "enqueue"]);
});

test("a stuck PR whose checks passed goes into the queue at once", async () => {
  const { writes, ship } = github([
    { autoMergeRequest: byWorkflow, mergeStateStatus: "CLEAN" },
    { state: "MERGED" },
  ]);
  assert.match((await ship()).message, /is merged/);
  assert.deepEqual(writes, ["enqueue"]);
});

test("a PR that never reaches the queue fails with the last cause", async () => {
  await assert.rejects(
    github([{ mergeStateStatus: "CLEAN" }], { refuse: ["enqueue"] }).ship(),
    /GitHub refused enqueue/,
  );
  await assert.rejects(github([new Error("offline")]).ship(), /offline/);
  const other = github([{ headRefOid: "0".repeat(40) }]);
  await assert.rejects(other.ship(), /not the pushed commit/);
  assert.deepEqual(other.writes, []);
});

test("checks that still run leave a personal request and are no success", async () => {
  const { writes, ship } = github([{}, { autoMergeRequest: byPerson }]);
  assert.equal((await ship()).status, "waiting");
  assert.deepEqual(writes, ["request"]);
});

test("a request stays waiting when the last read fails or the checks just passed", async () => {
  const requested = { autoMergeRequest: byPerson };
  for (const last of [
    new Error("offline"),
    { ...requested, mergeStateStatus: "CLEAN" },
  ]) {
    const { ship } = github([new Error("offline"), requested, requested, last]);
    assert.equal((await ship()).status, "waiting");
  }
  const refused = github([{ ...requested, mergeStateStatus: "CLEAN" }], {
    refuse: ["enqueue"],
  });
  await assert.rejects(refused.ship(), /GitHub refused enqueue/);
});

test("the last read confirms and never writes", async () => {
  const { writes, ship } = github([
    new Error("offline"),
    new Error("offline"),
    { mergeStateStatus: "CLEAN" },
    { isInMergeQueue: true },
  ]);
  assert.equal((await ship()).status, "done");
  assert.deepEqual(writes, ["enqueue"]);
  const late = github([
    new Error("offline"),
    new Error("offline"),
    new Error("offline"),
    { mergeStateStatus: "CLEAN" },
  ]);
  await assert.rejects(late.ship());
  assert.deepEqual(late.writes, []);
});

test("a failed read and a late commit are read again", async () => {
  const { ship } = github([
    new Error("offline"),
    { headRefOid: "0".repeat(40) },
    { isInMergeQueue: true },
  ]);
  assert.match((await ship()).message, /is in the merge queue/);
});

test("a pending merge request reports a conflict on the first read", async () => {
  const { ship, writes } = github([
    { autoMergeRequest: byPerson, mergeStateStatus: "DIRTY" },
    { isInMergeQueue: true },
  ]);
  await assert.rejects(ship(), /conflict/);
  assert.deepEqual(writes, []);
});

test("a PR that cannot merge fails without a request", async () => {
  const cases: [Partial<Pull>, boolean, RegExp][] = [
    [{ isDraft: true }, true, /draft/],
    [{ state: "CLOSED" }, true, /closed/],
    [{ mergeStateStatus: "DIRTY" }, true, /conflict/],
    [{}, false, /No maintainer sign-off/],
    [{ mergeStateStatus: "CLEAN" }, false, /No maintainer sign-off/],
  ];
  for (const [change, signed, message] of cases) {
    const { writes, ship } = github([change], { signed });
    await assert.rejects(ship(), message);
    assert.deepEqual(writes, []);
  }
});

test("a base branch without a queue and a login that cannot merge make no request", async () => {
  const noQueue = github([
    { isMergeQueueEnabled: false, mergeStateStatus: "CLEAN" },
  ]);
  assert.match((await noQueue.ship()).message, /no merge queue/);
  const reader = github([{}], { permission: "READ" });
  assert.match((await reader.ship()).message, /A maintainer adds/);
  assert.deepEqual([...noQueue.writes, ...reader.writes], []);
});

test("pr-ship project setting defaults to off and rejects invalid values", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pr-ship-settings-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const scriptsDir = path.join(dir, "scripts");
  const file = path.join(dir, PR_SHIP_PROJECT_FILE);

  assert.deepEqual(loadPrShipProjectSettings(dir), {});
  assert.equal(shouldQueueOnShip(dir), false);

  writeFileSync(path.join(dir, "README.md"), "");
  assert.equal(shouldQueueOnShip(dir), false);

  mkdirSync(scriptsDir, { recursive: true });
  writeFileSync(file, "{}\n", { flag: "wx" });
  assert.equal(shouldQueueOnShip(dir), false);

  writeFileSync(file, JSON.stringify({ mergeQueue: false }));
  assert.equal(shouldQueueOnShip(dir), false);

  writeFileSync(file, JSON.stringify({ mergeQueue: true }));
  assert.equal(shouldQueueOnShip(dir), true);

  for (const invalid of ["[]", '{"mergeQueue":"yes"}', '{"unknown":true}']) {
    writeFileSync(file, invalid);
    assert.throws(() => loadPrShipProjectSettings(dir), /Invalid/);
  }
  assert.ok(scriptsDir.endsWith("scripts"));
});
