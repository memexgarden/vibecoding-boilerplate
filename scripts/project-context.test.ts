import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

const request = (id: number, method: string, params = {}) =>
  JSON.stringify({ id, method, jsonrpc: "2.0", params }) + "\n";
const input =
  request(1, "initialize", { protocolVersion: "2025-06-18" }) +
  '{"jsonrpc":"2.0","method":"notifications/initialized"}\n';
const call = (name: string, args = {}) =>
  request(2, "tools/call", { name, arguments: args });

type Server = { command: string; args: string[] };
function sandbox(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "project-context-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    GIT_CONFIG_NOSYSTEM: "1",
    UNRELATED_VALUE: "should stay private",
    HOME: home,
    USERPROFILE: home,
    CONTEXT_MODE_DATA_DIR: home,
  };
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, env });
  const repo = (name: string) => {
    const cwd = join(home, name, "demo");
    mkdirSync(cwd, { recursive: true });
    git(cwd, "init", "-q");
    git(
      cwd,
      "-c",
      "user.name=Tester",
      "-c",
      "user.email=t@example.org",
      "commit",
      "-qm",
      "start",
      "--allow-empty",
    );
    return cwd;
  };
  const entry = join(home, "server.mjs");
  writeFileSync(
    join(home, "package.json"),
    JSON.stringify({ name: "context-mode", version: "2.2.25" }),
  );
  writeFileSync(
    entry,
    "process.stdout.write(JSON.stringify({cwd:process.cwd(),index:process.env.CONTEXT_MODE_DATA_DIR,unrelated:process.env.UNRELATED_VALUE}));",
  );
  function configure(cwd: string, id: string) {
    const config = JSON.parse(
      execFileSync(
        process.execPath,
        [join(import.meta.dirname, "project-context.ts"), "config", id, entry],
        { cwd, env, encoding: "utf8" },
      ),
    );
    return {
      memory: config["smart-compaction"] as Server,
      index: config["context-mode"] as Server,
    };
  }
  function launch(server: Server, cwd: string, messages = "") {
    return execFileSync(server.command, server.args, {
      cwd,
      env,
      input: messages,
      encoding: "utf8",
    }).trim();
  }
  return { repo, configure, launch, home, git, env };
}

test("project identity and repository identity both separate indexes", (t) => {
  const { repo, configure, launch, home, env } = sandbox(t);
  const a = repo("a"),
    b = repo("b");
  const first = configure(a, "one").index;
  const indexes = [
    first,
    configure(a, "two").index,
    configure(b, "one").index,
  ].map((s) => JSON.parse(launch(s, home)).index);
  assert.equal(new Set(indexes).size, 3);
  assert.ok(!indexes.includes(home));
  assert.equal(JSON.parse(launch(first, home)).cwd, a);
  assert.equal(JSON.parse(launch(first, home)).unrelated, undefined);
  assert.notEqual(
    spawnSync(first.command, first.args, { cwd: b, env }).status,
    0,
  );
  const changed = first.args.map((arg) => (arg === "one" ? "two" : arg));
  assert.notEqual(spawnSync(first.command, changed, { cwd: a, env }).status, 0);
});

test("agents can resume a shared task without exposing other tasks or projects", (t) => {
  const { repo, configure, launch, home, git } = sandbox(t);
  const root = repo("a");
  const linked = join(home, "linked");
  git(root, "worktree", "add", "-q", "--detach", linked, "HEAD");
  const first = configure(root, "one");
  const second = configure(linked, "one");
  assert.deepEqual(first, second);
  assert.equal(JSON.parse(launch(second.index, linked)).cwd, linked);
  const task = "../example";
  const resume = call("context_resume", { task });
  const text = "inspect the browser regression";
  const saved = launch(
    first.memory,
    root,
    input + call("context_handoff", { task, summary: text }),
  );
  assert.match(saved, /handoff/);
  assert.ok(launch(second.memory, linked, input + resume).includes(text));
  for (const server of [configure(root, "two"), configure(repo("b"), "one")]) {
    assert.ok(!launch(server.memory, home, input + resume).includes(text));
  }
  const result = launch(
    second.memory,
    linked,
    input +
      call("context_resume", { task: "other" }) +
      call("context_checkpoint", { task, summary: "missing milestone" }) +
      call("context_inspect") +
      call("context_inspect") +
      call("context_usage"),
  );
  assert.ok(!result.includes(text));
  assert.match(result, /Invalid milestone|Unexpected arguments/);
  assert.match(result, /Git summary unchanged/);
  assert.match(result, /omittedBytes/);
});

test("agents can checkpoint and inspect before a repository's first commit", (t) => {
  const { home, git, configure, launch } = sandbox(t);
  git(home, "init", "-q");
  const { memory } = configure(home, "new");
  const task = "setup";
  const result = launch(
    memory,
    home,
    input +
      call("context_checkpoint", {
        task,
        milestone: "investigation",
        summary: "Choose a test runner",
      }) +
      call("context_inspect") +
      call("context_search", { task, query: "test runner" }),
  );
  assert.doesNotMatch(result, /isError/);
  assert.match(result, /Choose a test runner/);
});

test("an interrupted checkpoint leaves prior and future updates readable", (t) => {
  const { repo, configure, launch } = sandbox(t);
  const root = repo("a");
  const { memory } = configure(root, "first");
  const task = "release";
  // Hold time fixed across two independent agents to force a publication tie.
  const agent = {
    ...memory,
    args: [
      "--import",
      "data:text/javascript,globalThis.Date=class extends Date{constructor(){super(1750000000000)}}",
      ...memory.args,
    ],
  };
  const run = (messages: string) => {
    const lines = launch(agent, root, input + messages)
      .split("\n")
      .slice(1);
    return lines.map((line) => {
      const { result } = JSON.parse(line);
      assert.ok(!result.isError);
      return JSON.parse(result.content[0].text);
    });
  };
  run(call("context_handoff", { task, summary: "prior handoff" }));
  const base = join(dirname(dirname(memory.args[0]!)), "memory");
  const folder = join(base, readdirSync(base)[0]!);
  writeFileSync(join(folder, "interrupted.tmp"), '{"summary":"partial');
  const resume = call("context_resume", { task });
  const health = call("context_health", { task });
  const [before, search, status] = run(
    resume + call("context_search", { task, query: "prior" }) + health,
  );
  assert.equal(before.updates[0].summary, "prior handoff");
  assert.deepEqual(search.updates, before.updates);
  assert.equal(status.updates, 1);
  assert.equal(status.milestone, "handoff");
  run(
    call("context_checkpoint", {
      task,
      milestone: "verification",
      summary: "tests passed",
    }),
  );
  const [after, latest] = run(resume + health);
  assert.equal(after.updates.length, 2);
  assert.equal(after.updates[0].summary, "prior handoff");
  assert.equal(after.updates[1].summary, "tests passed");
  assert.equal(latest.updates, 2);
  assert.equal(latest.milestone, "verification");
});

test("failed temporary file cleanup does not invite a duplicate handoff", (t) => {
  const { repo, configure, launch, home } = sandbox(t);
  const root = repo("a");
  const { memory } = configure(root, "first");
  const fixture = join(home, "cleanup.mjs");
  writeFileSync(
    fixture,
    `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    fs.unlinkSync = () => { throw new Error("Cannot remove temporary file"); };
    syncBuiltinESMExports();
  `,
  );
  const task = "cleanup";
  const result = launch(
    { ...memory, args: ["--import", fixture, ...memory.args] },
    root,
    input + call("context_handoff", { task, summary: "ready for review" }),
  );
  assert.match(
    launch(memory, root, input + call("context_resume", { task })),
    /ready for review/,
  );
  assert.doesNotMatch(result, /isError/);
  assert.match(result, /saved/);
});
