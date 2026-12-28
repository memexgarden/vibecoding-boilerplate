import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  PROJECT_RULES,
  argAfter,
  at,
  commitAll,
  firstCall,
  git,
  issue,
  pack,
  repository,
  run,
  type IssueFixture,
  type Repo,
} from "./agent-review-fixtures.ts";
import { refusalOf } from "./agent-review-guard.ts";

const PROMPT = ".agents/review/prompt.md";
const RULES = ".agents/review/project-rules.md";
const SECTION = /^## Reading scope\n[^]*?(?=^## )/m;
const EMPTY = { findings: [], notes: [], earlier: [] };
const IDENTITY = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];

// A project that wrote its own reading section before the template had one.
const OWN_SECTION = `## What to read

Read the diff with \`git diff {{FROM}} {{HEAD}} -- <file>\`.
`;
const OWN_RULES = `${PROJECT_RULES}\n${OWN_SECTION}`;

const headings = (text: string) =>
  [...text.matchAll(/^### +(.+?) *$/gm)].map(([, name]) => name);
const flat = (text: string) => text.replace(/\s+/g, " ");

/** A pull request that adds `src/app.ts`, in a project with `rules`. */
async function pullRequest(
  context: TestContext,
  rules = PROJECT_RULES,
): Promise<Repo> {
  const { directory } = await repository(context);
  await writeFile(path.join(directory, RULES), rules);
  const base = commitAll(directory, "Add the project rules");
  await mkdir(path.join(directory, "src"), { recursive: true });
  await writeFile(path.join(directory, "src/app.ts"), "export const a = 1;\n");
  return { directory, base, head: commitAll(directory, "Add the app") };
}

async function review({
  repo,
  model = "claude",
  earlier,
}: {
  repo: Repo;
  model?: "claude" | "codex";
  earlier?: {
    reviewed: string;
    base: string;
    issues?: IssueFixture[];
    textChanged?: boolean;
  };
}): Promise<{ prompt: string; section: string; output: string }> {
  const result = await run({
    repo,
    command: model,
    action: "synchronize",
    env: {
      CLAUDE_CODE_OAUTH_TOKEN: "token",
      CODEX_AUTH_JSON: "{}",
      ...(earlier && {
        EARLIER_REVIEW: pack({
          head: earlier.reviewed,
          comment: 99,
          master: true,
          issues: [],
          ...earlier,
        }),
      }),
      FAKE_CLAUDE_OUTPUT: JSON.stringify({ structured_output: EMPTY }),
      FAKE_CODEX_MESSAGE: JSON.stringify(EMPTY),
    },
  });
  assert.equal(result.outputs.status, "ok", result.output);
  const { args } = firstCall(result);
  const prompt =
    model === "claude" ? argAfter(args, "-p") : at(args, args.length - 1);
  const [section] = prompt.match(SECTION) ?? [];
  assert.ok(section, prompt);
  assert.doesNotMatch(prompt, /\{\{/);
  return { prompt, section, output: result.output };
}

for (const model of ["claude", "codex"] as const) {
  test(`a later review tells ${model} to read the new commits, and each rule stays`, async (context) => {
    const first = await pullRequest(context);
    const { directory, base, head: reviewed } = first;
    await writeFile(
      path.join(directory, "src/next.ts"),
      "export const b = 2;\n",
    );
    const repo = { ...first, head: commitAll(directory, "Add the next file") };
    const { prompt, section } = await review({
      repo,
      model,
      earlier: { reviewed, base },
    });
    assert.ok(
      section.includes(`git diff --stat ${reviewed} ${repo.head}`),
      section,
    );
    assert.ok(
      section.includes(`git diff ${reviewed} ${repo.head} -- <file>`),
      section,
    );
    assert.deepEqual(headings(prompt), [
      ...headings(await readFile(path.join(directory, PROMPT), "utf8")),
      ...headings(PROJECT_RULES),
    ]);
    // The search for secrets still reads each commit.
    assert.ok(
      prompt.includes(`git log -p ${reviewed}..${repo.head} -- <file>`),
      prompt,
    );
  });
}

test("a first review and a review after a rebase read each change", async (context) => {
  const repo = await pullRequest(context);
  const { base, directory, head } = repo;
  const whole = `git diff --stat ${base} ${head}`;
  const first = await review({ repo });
  assert.ok(first.section.includes(whole), first.section);
  // A commit outside the history of the head, as after a rebase.
  const reviewed = git(
    directory,
    ...IDENTITY,
    "commit-tree",
    `${head}^{tree}`,
    "-p",
    base,
    "-m",
    "Before the rebase",
  );
  const rebased = await review({ repo, earlier: { reviewed, base } });
  assert.ok(rebased.section.includes(whole), rebased.section);
});

test("a merge of main keeps its commits out and still rereads its documents and rules", async (context) => {
  const first = await pullRequest(context);
  const { directory, base, head: reviewed } = first;
  git(directory, "switch", "--quiet", "-c", "main", base);
  await writeFile(path.join(directory, "upstream.txt"), "main\n");
  await writeFile(
    path.join(directory, "docs/agents/setup.md"),
    "# Setup\n\nFrom main.\n",
  );
  await writeFile(
    path.join(directory, RULES),
    `${PROJECT_RULES}\n### rule-from-main\n\nA rule that main adds.\n`,
  );
  const main = commitAll(directory, "Change main");
  git(directory, "switch", "--quiet", "--detach", reviewed);
  git(directory, ...IDENTITY, "merge", "--quiet", "--no-edit", main);
  await writeFile(path.join(directory, "src/next.ts"), "export const b = 2;\n");
  const head = commitAll(directory, "Add the next file");
  const { prompt, section } = await review({
    repo: { directory, base: main, head },
    earlier: { reviewed, base },
  });
  const from = section.match(/git diff --stat (\w+) /)?.[1];
  assert.ok(from, section);
  assert.equal(
    git(directory, "diff", "--name-only", from, head),
    "src/next.ts",
  );
  assert.match(
    prompt,
    /changed these rules of the review: [^.]*`rule-from-main`\. Check/,
  );
  assert.match(
    prompt,
    /change these documents of the agents:\n\n- "docs\/agents\/setup\.md"/,
  );
  assert.ok(
    flat(section).includes(
      `documents or changed rules, check them from ${main} to ${head} as it says`,
    ),
    section,
  );
});

test("a changed description keeps its own scope", async (context) => {
  const repo = await pullRequest(context);
  const { prompt, section } = await review({
    repo,
    earlier: { reviewed: repo.head, base: repo.base, textChanged: true },
  });
  assert.match(
    prompt,
    /After that review, only the title or the description changed\./,
  );
  assert.match(
    flat(section),
    /only the title or the description changed, follow it instead of steps 1 and 2/,
  );
});

test("the guard permits each command of the section, and an open finding gets a diff of its file", async (context) => {
  const first = await pullRequest(context);
  const { directory, base, head: reviewed } = first;
  await writeFile(path.join(directory, "src/app.ts"), "export const a = 2;\n");
  await writeFile(path.join(directory, "src/user.ts"), 'import "./app.ts";\n');
  const repo = { ...first, head: commitAll(directory, "Correct the app") };
  const { prompt, section } = await review({
    repo,
    earlier: {
      reviewed,
      base,
      issues: [
        issue("F1", {
          rule: "stale-document",
          file: "src/app.ts",
          line: 1,
          quote: "export const a = 1;",
        }),
      ],
    },
  });
  assert.match(prompt, /After the review of commit \w+, 1 finding/);
  const commands = [...section.matchAll(/`(git [^`]+)`/g)].map(
    ([, command = ""]) =>
      command
        .replace("<earlier commit>", reviewed)
        .replace("<file>", "src/app.ts")
        .replace("<text>", "app.ts"),
  );
  assert.equal(commands.length, 4);
  const outputs = commands.map((command) => {
    assert.equal(
      refusalOf({ tool_name: "Bash", tool_input: { command } }, directory),
      undefined,
      command,
    );
    return git(directory, ...command.replaceAll("'", "").split(" ").slice(1));
  });
  assert.match(at(outputs), /src\/app\.ts/);
  assert.match(at(outputs, 2), /:src\/user\.ts:1:import/);
  assert.match(at(outputs, 3), /^-export const a = 1;$/m);
  assert.doesNotMatch(at(outputs, 3), /user\.ts/);
});

test("a sync that adds the section keeps the rules and the reading section of the project, and CI reads each change once more", async (context) => {
  const { directory } = await pullRequest(context, OWN_RULES);
  const prompt = path.join(directory, PROMPT);
  const current = await readFile(prompt, "utf8");
  const older = current.replace(SECTION, "");
  assert.notEqual(older, current);
  await writeFile(prompt, older);
  const base = commitAll(directory, "The project before the sync");
  await writeFile(path.join(directory, "src/app.ts"), "export const a = 2;\n");
  const reviewed = commitAll(directory, "Change the app");
  await writeFile(prompt, current);
  const head = commitAll(directory, "Sync the template");
  const synced = await review({
    repo: { directory, base, head },
    earlier: { reviewed, base },
  });
  assert.match(
    synced.output,
    /in each change, because the text of the review outside its rules changed/,
  );
  assert.ok(
    synced.section.includes(`git diff --stat ${base} ${head}`),
    synced.section,
  );
  assert.deepEqual(headings(synced.prompt), [
    ...headings(current),
    ...headings(OWN_RULES),
  ]);
  assert.ok(
    synced.prompt.includes(
      OWN_SECTION.replace("{{FROM}}", base).replace("{{HEAD}}", head).trim(),
    ),
    synced.prompt,
  );
});
