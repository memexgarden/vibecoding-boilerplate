import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  commit,
  createProject,
  git,
  readProjectFile,
  sync,
  templateCommit,
  write,
} from "./sync-template-fixtures.ts";

// The project owns the schedule of its black box suite, but the file is in no
// list of `template-paths.json`, so that a change to the call of the suite
// reaches each project.
const SCHEDULE = ".github/workflows/black-box-schedule.yml";

const schedule = ({
  cron,
  permissions,
}: {
  cron: string;
  permissions: string[];
}) =>
  [
    "name: Black box schedule",
    "on:",
    "  schedule:",
    `    - cron: "${cron}"`,
    "",
    "jobs:",
    "  black-box:",
    "    permissions:",
    ...permissions.map((permission) => `      ${permission}`),
    "    uses: ./.github/workflows/black-box-suite.yml",
    "",
  ].join("\n");

const TEMPLATE_CRON = "0 0 * * 1,4";
const FIRST_CALL = ["contents: read", "issues: write"];
const NEW_CALL = [...FIRST_CALL, "actions: read"];

/** A project that took the schedule of the template in an earlier sync. */
async function projectWithSchedule(context: TestContext) {
  const { template, project } = await createProject(context);
  const added = await templateCommit({
    template,
    message: "Add the black box schedule",
    files: {
      [SCHEDULE]: schedule({ cron: TEMPLATE_CRON, permissions: FIRST_CALL }),
    },
  });
  assert.equal(sync(project, "plan", "--target", added).status, 0);
  assert.equal(sync(project, "apply").status, 0);
  assert.equal(sync(project, "finish").status, 0);
  return { template, project };
}

async function changeTheCall(template: string): Promise<string> {
  return templateCommit({
    template,
    message: "Give the suite read access to the run artifacts",
    files: {
      [SCHEDULE]: schedule({ cron: TEMPLATE_CRON, permissions: NEW_CALL }),
    },
  });
}

test("keeps the black box schedule deleted when the template changes the call of the suite", async (context) => {
  const { template, project } = await projectWithSchedule(context);
  await rm(path.join(project, SCHEDULE));
  commit(project, "Stop the scheduled black box runs");
  const change = await changeTheCall(template);
  assert.equal(sync(project, "plan", "--target", change).status, 0);

  const result = sync(project, "apply");

  assert.equal(result.status, 0, result.output);
  assert.ok(!existsSync(path.join(project, SCHEDULE)));
  assert.equal(git(project, "ls-files", "--", SCHEDULE), "");
});

test("keeps the project's own schedule and takes the template change to the call of the suite", async (context) => {
  const { template, project } = await projectWithSchedule(context);
  await write(project, {
    [SCHEDULE]: schedule({ cron: "0 0 * * *", permissions: FIRST_CALL }),
  });
  commit(project, "Run the black box suite each day");
  const change = await changeTheCall(template);
  assert.equal(sync(project, "plan", "--target", change).status, 0);

  const result = sync(project, "apply");

  assert.equal(result.status, 0, result.output);
  assert.equal(
    await readProjectFile(project, SCHEDULE),
    schedule({ cron: "0 0 * * *", permissions: NEW_CALL }),
  );
});
