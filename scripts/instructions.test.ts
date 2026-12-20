import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" });
const write = (name: string) => {
  mkdirSync(path.dirname(name), { recursive: true });
  writeFileSync(name, "# Rules\n");
};

test("linked worktrees share preferences and keep private rules outside core", (t) => {
  const temp = realpathSync(mkdtempSync(path.join(tmpdir(), "instructions-")));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const main = path.join(temp, "app");
  const work = path.join(temp, "work");
  const team = path.join(temp, "team");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "main");
  write(path.join(main, ".agents/core/AGENTS.md"));
  writeFileSync(path.join(main, "template-version.json"), "{}");
  cpSync(import.meta.dirname + "/instructions.mjs", main + "/instructions.mjs");
  git(main, "add", ".");
  git(
    main,
    "-c",
    "user.name=Local",
    "-c",
    "user.email=local@example.org",
    "commit",
    "-qm",
    "Start",
  );
  git(main, "worktree", "add", "-q", "-b", "change", work);
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ["instructions.mjs", ...args], {
      cwd: work,
      encoding: "utf8",
    });
  const personal = path.join(main, ".agents/personal/preferences.md");
  write(personal);
  assert.equal(run("--target", "personal").stdout.trim(), personal);
  assert.equal(
    run("--target", "review").stdout.trim(),
    path.join(work, ".agents/project/review/AGENTS.md"),
  );
  git(work, "config", "template.projectInstructions", team);
  assert.notEqual(run("review").status, 0);
  write(path.join(team, "AGENTS.md"));
  write(path.join(team, "review/AGENTS.md"));
  write(path.join(team, "deployment/AGENTS.md"));
  assert.deepEqual(run("review").stdout.trim().split("\n"), [
    path.join(work, ".agents/core/AGENTS.md"),
    path.join(team, "AGENTS.md"),
    path.join(team, "review/AGENTS.md"),
    personal,
  ]);
  assert.equal(run("--verify").status, 0);
  write(path.join(work, ".agents/core/testing/AGENTS.md"));
  git(work, "add", ".");
  assert.match(run("--verify").stderr, /Change shared instructions upstream/);
  write(path.join(work, ".agents/project/AGENTS.md"));
  assert.match(run("review").stderr, /Choose either/);
});

test("only template maintainers inherit the template's publishing policy", (t) => {
  const cwd = realpathSync(mkdtempSync(path.join(tmpdir(), "publishing-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  git(cwd, "init", "-q");
  const shared = path.join(cwd, ".agents/core/AGENTS.md");
  const policy = path.join(cwd, ".agents/maintainers/publishing/AGENTS.md");
  write(shared);
  write(policy);
  const guides = () =>
    execFileSync(
      process.execPath,
      [path.join(import.meta.dirname, "instructions.mjs"), "publishing"],
      { cwd, encoding: "utf8" },
    )
      .trim()
      .split("\n");
  assert.deepEqual(guides(), [shared, policy]);
  writeFileSync(path.join(cwd, "template-version.json"), "{}");
  assert.deepEqual(guides(), [shared]);
  const own = path.join(cwd, ".agents/project/publishing/AGENTS.md");
  write(own);
  assert.deepEqual(guides(), [shared, own]);
});
