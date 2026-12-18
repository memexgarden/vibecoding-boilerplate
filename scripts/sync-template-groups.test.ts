import assert from "node:assert/strict";
import test from "node:test";
import {
  createProject,
  git,
  readProjectFile,
  short,
  sync,
  templateCommit,
} from "./sync-template-fixtures.ts";

test("plan groups a branch that merged main and keeps a separate fix available", async (context) => {
  const { project, template } = await createProject(context);
  git(template, "switch", "-qc", "search");
  const feature = await templateCommit({
    template,
    message: "Build the index",
    files: { "index.txt": "search\n" },
  });
  git(template, "switch", "-q", "main");
  const direct = await templateCommit({
    template,
    message: "Update the help",
    files: { "help.txt": "help\n" },
  });
  git(template, "switch", "-q", "search");
  git(template, "merge", "--quiet", "main", "-m", "Merge main into search");
  const fix = await templateCommit({
    template,
    message: "Keep result order stable",
    files: { "order.txt": "stable\n" },
  });
  git(template, "switch", "-q", "main");
  git(
    template,
    "merge",
    "--quiet",
    "--no-ff",
    "search",
    "-m",
    "Support offline search (#42)\n\n## Intent\nSearch saved pages offline.\n\n## Checks\nOther details",
  );
  const merge = git(template, "rev-parse", "HEAD");
  const plan = sync(project, "plan", "--target", merge);
  assert.equal(plan.status, 0, plan.output);
  assert.match(
    plan.output,
    /Update the help[\s\S]*Merge \w+  Support offline search \(#42\) \(take 2\)/,
  );
  assert.match(
    plan.output,
    /Intent: Search saved pages offline\.\n.*Build the index\n.*Keep result order stable/,
  );
  assert.doesNotMatch(plan.output, /Other details|Merge main into search/);
  assert.equal(plan.output.split(short(direct)).length, 2);

  assert.equal(sync(project, "skip", feature, "No search index").status, 0);
  const next = sync(project, "plan");
  assert.match(next.output, /skipped 1, take 1/);
  assert.ok(next.output.includes(`${short(feature)}  Build the index`));
  assert.match(next.output, /No search index/);
  assert.ok(next.output.includes(`${short(fix)}  Keep result order stable`));
  const result = sync(project, "apply");
  assert.equal(result.status, 0, result.output);
  assert.equal(await readProjectFile(project, "order.txt"), "stable\n");
  await assert.rejects(readProjectFile(project, "index.txt"));
  assert.equal(await readProjectFile(project, "help.txt"), "help\n");
  assert.ok(
    git(project, "log", "--format=%B").includes(
      `(cherry picked from commit ${fix})`,
    ),
  );
});

test("plan shows only new members of a legacy merge after a sync to a branch commit", async (context) => {
  const { project, template } = await createProject(context);
  git(template, "switch", "-qc", "feature");
  const first = await templateCommit({
    template,
    message: "Add the first file",
    files: { "first.txt": "first\n" },
  });
  await templateCommit({
    template,
    message: "Add the second file",
    files: { "second.txt": "second\n" },
  });
  git(template, "switch", "-q", "main");
  git(
    template,
    "merge",
    "--quiet",
    "--no-ff",
    "feature",
    "-m",
    "Merge pull request #12 from team/feature\n\nAdd two files",
  );
  const merge = git(template, "rev-parse", "HEAD");
  assert.equal(sync(project, "plan", "--target", first).status, 0);
  assert.equal(sync(project, "apply").status, 0);
  assert.equal(sync(project, "finish").status, 0);
  const plan = sync(project, "plan", "--target", merge);
  assert.equal(plan.status, 0, plan.output);
  assert.match(
    plan.output,
    /#12 Add two files \(take 1\)\n.*Add the second file/,
  );
  assert.doesNotMatch(plan.output, /take\s+\w+  Add the first file/);
});

test("review follows merge order while apply keeps Git's topological order", async (context) => {
  const { project, template, start } = await createProject(context);
  for (const topic of ["search", "export"]) {
    git(template, "switch", "-qc", topic, start);
    await templateCommit({
      template,
      message: `Add ${topic}`,
      files: { [`${topic}.txt`]: `${topic}\n` },
    });
    git(template, "switch", "-q", "main");
    git(
      template,
      "merge",
      "--quiet",
      "--no-ff",
      topic,
      "-m",
      `Support ${topic}`,
    );
  }
  const tip = git(template, "rev-parse", "HEAD");
  await templateCommit({
    template,
    message: "Later work",
    files: { "later.txt": "later\n" },
  });
  const plan = sync(project, "plan", "--target", tip);
  assert.equal(plan.status, 0, plan.output);
  assert.match(
    plan.output,
    /Support search .*\n.*Add search[\s\S]*Support export .*\n.*Add export/,
  );
  assert.doesNotMatch(plan.output, /Later work/);
  const before = git(project, "rev-parse", "HEAD");
  const result = sync(project, "apply");
  assert.equal(result.status, 0, result.output);
  assert.equal(
    git(project, "log", "--reverse", "--format=%s", `${before}..HEAD`),
    git(
      template,
      "log",
      "--reverse",
      "--topo-order",
      "--no-merges",
      "--format=%s",
      `${start}..${tip}`,
    ),
  );
});
