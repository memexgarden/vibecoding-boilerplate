import { runTestCommand } from "./test-command.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { selectCheckScripts } from "./run-ci-checks.ts";
import {
  estimateScriptTestWeight,
  parseShard,
  selectScriptTests,
} from "./run-script-tests.ts";

test("parseShard accepts valid 1-based shards and rejects invalid specs", () => {
  assert.deepEqual(parseShard("1/3"), { index: 1, count: 3 });
  assert.deepEqual(parseShard(" 3/3 "), { index: 3, count: 3 });
  assert.throws(() => parseShard("0/3"), /between 1 and 3/);
  assert.throws(() => parseShard("4/3"), /between 1 and 3/);
  assert.throws(() => parseShard("1/0"), /at least 1/);
  assert.throws(() => parseShard("one/three"), /<index>\/<count>/);
});

test("selectScriptTests orders heaviest files first and partitions every file across shards once", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "script-shards-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, "scripts"), { recursive: true });

  const fixtureFiles: Record<string, string> = {
    "scripts/heavy.test.ts": Array.from(
      { length: 12 },
      (_, i) => `test("case ${i}", () => {});\n`,
    ).join(""),
    "scripts/medium-a.test.ts": Array.from(
      { length: 6 },
      (_, i) => `test("case ${i}", () => {});\n`,
    ).join(""),
    "scripts/medium-b.test.ts": Array.from(
      { length: 6 },
      (_, i) => `test("case ${i}", () => {});\n`,
    ).join(""),
    "scripts/light-a.test.ts": 'test("case", () => {});\n',
    "scripts/light-b.test.ts": 'test("case", () => {});\n',
    "scripts/light-c.test.ts": 'test("case", () => {});\n',
  };
  for (const [file, content] of Object.entries(fixtureFiles)) {
    writeFileSync(path.join(dir, file), content);
  }

  const all = selectScriptTests({ root: dir });
  assert.equal(all[0], "scripts/heavy.test.ts");
  assert.equal(all.length, Object.keys(fixtureFiles).length);

  const shards = [1, 2, 3].map((index) =>
    selectScriptTests({ root: dir, shard: { index, count: 3 } }),
  );
  const combined = shards.flat().toSorted();
  assert.deepEqual(combined, Object.keys(fixtureFiles).toSorted());

  const weights = shards.map((shard) =>
    shard.reduce(
      (sum, file) => sum + estimateScriptTestWeight(path.join(dir, file)),
      0,
    ),
  );
  // Heavy file lands alone or with only light files; mediums balance the other bins.
  assert.ok(
    Math.max(...weights) - Math.min(...weights) <=
      estimateScriptTestWeight(path.join(dir, "scripts/heavy.test.ts")),
    `Expected balanced shard weights, got ${weights.join(", ")}`,
  );
});

test("a timed out command cannot count as an expected failure", () => {
  assert.throws(
    () =>
      runTestCommand(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
        cwd: process.cwd(),
        env: process.env,
        timeout: 100,
      }),
    /ETIMEDOUT/,
  );
});

test("local checks replace only the full script suite and keep the fast checks", () => {
  const { scripts } = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  const checks = (name: string) =>
    selectCheckScripts(scripts, scripts[name].split('"')[1]);
  const fast = Object.keys(scripts).filter(
    (name) => name.startsWith("check:") && name !== "check:scripts",
  );
  assert.deepEqual(checks("ci:checks:fast"), fast);
  assert.deepEqual(
    checks("ci:checks").toSorted(),
    [...fast, "test:scripts:affected"].toSorted(),
  );
  assert.match(scripts["test:scripts:affected"], /--affected/);
  assert.doesNotMatch(
    scripts["test:scripts"] + scripts["check:scripts"],
    /affected/,
  );
});

test("local selection follows changed scripts through fixtures and skips unrelated tests", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "affected-scripts-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: os.devNull,
        GIT_CONFIG_NOSYSTEM: "1",
      },
    });
  const put = (file: string, text = "") =>
    writeFileSync(path.join(root, "scripts", file), text);
  const commit = () => {
    git("add", ".");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "commit",
      "-qm",
      "test",
    );
  };
  const selected = () => selectScriptTests({ root, affected: true }).toSorted();

  git("init", "-q", "-b", "main");
  mkdirSync(path.join(root, "scripts"));
  put("other.test.ts", 'import "./unrelated.ts";');
  put("unrelated.ts", '// See "scripts/cli.ts" for an example.');
  put("cli.ts", 'import "./shared.ts";');
  put("shared.ts", 'import "./cli.ts";');
  put("fixture.ts", 'spawnSync(process.execPath, ["scripts/cli.ts"]);');
  put("via-fixture.test.ts", 'import "./fixture.ts";');
  put("paired.mjs");
  put("paired.test.ts");
  put("removed.ts");
  put("consumer.test.ts", 'import "./removed.ts";');
  put("data.json", "1");
  put("child.ts");
  put("paths.ts", 'export const dataFile2 = "scripts/data.json";');
  put(
    "runner.ts",
    'import { dataFile2 } from "./paths.ts"; run("scripts/child.ts", dataFile2);',
  );
  put("via-runner.test.ts", 'run("runner.ts");');
  put(
    "paths-only.test.ts",
    'import { other } from "./paths.ts"; import "./list.ts";',
  );
  put("list.ts", 'export const FILES = [\n  "scripts/child.ts",\n];\n');
  commit();
  git("switch", "-qc", "feature");
  writeFileSync(path.join(root, "guide.md"), "docs");
  commit();
  assert.deepEqual(selected(), []);
  assert.equal(selectScriptTests({ root }).length, 6);

  put("shared.ts", 'import "./cli.ts"; export const change = 1;');
  commit();
  assert.deepEqual(selected(), ["scripts/via-fixture.test.ts"]);
  put("paired.mjs", "export {};");
  git("add", "scripts/paired.mjs");
  rmSync(path.join(root, "scripts/removed.ts"));
  put("new.test.ts");
  assert.deepEqual(selected(), [
    "scripts/consumer.test.ts",
    "scripts/new.test.ts",
    "scripts/paired.test.ts",
    "scripts/via-fixture.test.ts",
  ]);

  for (const file of ["data.json", "child.ts"]) {
    commit();
    git("branch", "-f", "main");
    put(file, "2");
    assert.deepEqual(selected(), ["scripts/via-runner.test.ts"], file);
  }
});

test("local selection finds the tests that read a changed file outside scripts", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "affected-files-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: os.devNull,
        GIT_CONFIG_NOSYSTEM: "1",
      },
    });
  const put = (file: string, text = "") => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  const files = [
    ".github/workflows/ci.yml",
    "docs/agents/ci.md",
    "docs/other.md",
    "lint/rule.ts",
    "server/src/features/core/api.ts",
    "server/src/features/notes/notes.ts",
    "testing/data.json",
    "scripts/data.txt",
  ];
  files.forEach((file) => put(file));
  // CI does not count this test as an input, but still runs it.
  put(
    "scripts/ci-inputs.project.json",
    JSON.stringify({
      exclude: { scriptTests: ["scripts/excluded.test.ts"] },
    }),
  );
  put("lint/plugin.ts", 'import "./rule.ts";');
  put("scripts/checker.ts", 'read(path.join(root, "docs/agents/ci.md"));');
  put("scripts/own.ts", 'new URL("../testing/data.json", import.meta.url);');
  put("scripts/a-fixture.ts", 'write("docs"); copy("docs/agents/ci.md");');
  const tests: Record<string, string> = {
    all: "// @reads .",
    built: 'import "../server/dist/features/core/api.js";',
    checker: 'import "./checker.ts";',
    excluded: 'read("testing/data.json");',
    fixture: 'import "./a-fixture.ts";',
    folder: 'readdirSync(path.join(root, "docs", "agents"));',
    imports: 'import "../lint/plugin.ts";',
    marked: "// @reads ./docs/other.md lint scripts/data.txt",
    own: 'import "./own.ts";',
    template: "new URL(`../.github/workflows/${name}.yml`, import.meta.url);",
    unrelated: 'path.join(".", "..");',
  };
  for (const [name, text] of Object.entries(tests)) {
    put(`scripts/${name}.test.ts`, text);
  }
  git("init", "-q", "-b", "main");
  git("add", ".");
  git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-qm",
    "test",
  );
  const selected = Object.fromEntries(
    files.map((file) => {
      put(file, "changed");
      const names = selectScriptTests({ root, affected: true })
        .map((name) => path.basename(name, ".test.ts"))
        .toSorted();
      git("checkout", "-q", "--", ".");
      return [file, names];
    }),
  );
  assert.deepEqual(selected, {
    ".github/workflows/ci.yml": ["all", "template"],
    "docs/agents/ci.md": ["all", "fixture", "folder"],
    // A path in parts also counts by its first folder.
    "docs/other.md": ["all", "folder", "marked"],
    "lint/rule.ts": ["all", "imports", "marked"],
    "server/src/features/core/api.ts": ["all", "built"],
    // Hosted CI does not count feature source as an input either.
    "server/src/features/notes/notes.ts": [],
    "testing/data.json": ["all", "excluded", "own"],
    "scripts/data.txt": ["all", "marked"],
  });
});
