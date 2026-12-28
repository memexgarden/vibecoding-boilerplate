import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const check = fileURLToPath(
  new URL("../testing/performance/check.mjs", import.meta.url),
);

// The real runner measures this app. Only the browser is a stand-in: it
// reports as many commits as client/page.txt says.
const registration = `
import { EventEmitter } from "node:events";
import { appendFileSync, readFileSync } from "node:fs";

const stats = () => ({
  commits: Number(readFileSync("client/page.txt", "utf8")),
  mounts: 1, updates: 1, unmounts: 1, rowMeasurements: 1, measuredRows: 1,
  rowRemounts: 1, renderFrames: 1, frames: 1, longFrames: 1, worstFrameMs: 1,
  mountedRows: 1,
});

function devtools() {
  let now = 0;
  const cdp = new EventEmitter();
  cdp.send = async (method) => {
    if (method === "Performance.getMetrics") {
      now += 1;
      return { metrics: [
        { name: "Timestamp", value: now },
        { name: "LayoutCount", value: now },
        { name: "RecalcStyleCount", value: now },
      ] };
    }
    if (method === "Tracing.end") {
      const value = Array.from({ length: now }, (_, i) => (i + 1) * 1e6)
        .flatMap((ts) => [{ name: "DrawFrame", ts }, { name: "Paint", ts }]);
      cdp.emit("Tracing.dataCollected", { value });
      setImmediate(() => cdp.emit("Tracing.tracingComplete", {}));
    }
  };
  return cdp;
}

const page = {
  setDefaultTimeout() {},
  on() {},
  async addInitScript() {},
  async waitForTimeout() {},
  evaluate: async (fn) => String(fn).includes(".read()") ? stats() : undefined,
};
const context = {
  async route() {},
  newPage: async () => page,
  newCDPSession: async () => devtools(),
  async close() {},
};
const browser = {
  newContext: async () => context,
  version: () => process.env.TEST_BROWSER,
  async close() {},
};

export default {
  dataset: "data-v1",
  journeyVersion: "journey-v1",
  automatic: { local: true, hosted: true },
  threshold: 0.2,
  metrics: ["commits"],
  paths: { include: ["client/"], exclude: ["*.test.ts"] },
  environment: ["APP_THEME"],
  probe: { rows: "li", rowKey: "id" },
  chromium: () => ({ launch: async () => {
    if (process.env.TEST_LAUNCH_FAIL) {
      throw new Error("could not launch browser");
    }
    return browser;
  } }),
  async start() {
    appendFileSync(".cache/runs", "x");
    if (process.env.TEST_FAIL) {
      throw new Error("the app did not start");
    }
    if (process.env.TEST_EDIT) {
      appendFileSync(process.env.TEST_EDIT, "edited");
    }
    return { origin: "http://127.0.0.1:1", async stop() {} };
  },
  async journey({ phase }) {
    for (const name of ["open", "expand", "collapse", "scroll", "return"]) {
      await phase(name, async () => undefined);
    }
    return { target: 0 };
  },
};
`;

function checkout(context: TestContext) {
  const root = realpathSync(
    mkdtempSync(path.join(os.tmpdir(), "benchmark-reuse-")),
  );
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const read = (file: string) => readFileSync(path.join(root, file), "utf8");
  const write = (file: string, content: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  };
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const commit = (message: string) => {
    git("add", "-A");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Benchmark test");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", "/dev/null");
  write(".gitignore", ".cache\nnode_modules\n.env\n.env.*\n");
  write(".cache/runs", "");
  write("node_modules/.pnpm/lock.yaml", "packages: 1");
  write("testing/performance.project.mjs", registration);
  write("client/page.txt", "10");
  write("server/api.ts", "export {};\n");

  let base = "";
  const run = (args: string[] = [], env: NodeJS.ProcessEnv = {}) => {
    const result = spawnSync(process.execPath, [check, ...args], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        GITHUB_OUTPUT: "",
        RENDER_BENCHMARK: "",
        PROJECT_PUBLISH_ROOT: root,
        PROJECT_PUBLISH_BASE: base,
        TEST_BROWSER: "1.0",
        ...env,
      },
    });
    return { status: result.status, output: result.stdout + result.stderr };
  };
  const runs = () => read(".cache/runs").length;
  const passes = (
    expected: "measured" | "reused",
    { args = [], env = {}, reason = "" }: PassOptions = {},
  ) => {
    const before = runs();
    const result = run(args, env);
    assert.equal(result.status, 0, result.output);
    assert.equal(
      runs() - before,
      expected === "measured" ? 1 : 0,
      `${reason}\n${result.output}`,
    );
    return result.output;
  };

  commit("App without a baseline");
  passes("measured", { args: ["--update"] });
  base = commit("Base");
  // Twice the work of the baseline, so that each pass has review flags.
  write("client/page.txt", "20");
  return { root, read, write, git, commit, run, passes };
}

interface PassOptions {
  args?: string[];
  env?: NodeJS.ProcessEnv;
  reason?: string;
}

const reviewLines = (output: string) =>
  output.split("\n").filter((line) => line.includes("REVIEW "));

test("a pass and its review flags stay valid across commits of the same inputs", (context) => {
  const { git, write, commit, passes } = checkout(context);
  const measuredHead = git("rev-parse", "HEAD");
  const flags = reviewLines(passes("measured"));
  assert.equal(flags.length, 10);

  // The commit moves the measured change from the working tree to the index.
  commit("Change the page");
  assert.deepEqual(reviewLines(passes("reused")), flags);

  write("docs/notes.md", "Notes");
  write("README.md", "Read me");
  write("client/page.test.ts", "export {};");
  write("server/api.test.ts", "export {};");
  const head = commit("Add documents and tests");
  const output = passes("reused");
  assert.deepEqual(reviewLines(output), flags);
  assert.ok(output.includes(`measured at ${measuredHead}`), output);
  assert.ok(output.includes(`${head} has the same inputs`), output);

  // An earlier pass still counts after a run of other inputs.
  write("client/page.txt", "30");
  passes("measured");
  write("client/page.txt", "20");
  assert.deepEqual(reviewLines(passes("reused")), flags);
});

test("each input outside the registered paths starts a new run", (context) => {
  const { write, commit, passes } = checkout(context);
  passes("measured");
  for (const [file, content] of [
    ["server/api.ts", "export const changed = true;\n"],
    ["tsconfig.base.json", "{}"],
    [".nvmrc", "26"],
    ["scripts/build-config.mjs", "export default {};"],
    // Git ignores these three.
    [".env", "PORT=1"],
    ["client/.env.local", "VITE_API_BASE_URL=http://127.0.0.1"],
    ["node_modules/.pnpm/lock.yaml", "packages: 2"],
  ] as const) {
    write(file, content);
    passes("measured", { reason: file });
    passes("reused", { reason: file });
  }
  commit("Change the inputs");
  passes("reused");
  for (const env of [{ VITE_FLAG: "1" }, { APP_THEME: "dark" }]) {
    passes("measured", { env, reason: JSON.stringify(env) });
    passes("reused", { env, reason: JSON.stringify(env) });
  }
});

test("a failed browser launch during verification invalidates the cached pass", (context) => {
  const { run, passes } = checkout(context);
  passes("measured");
  const failed = run([], { TEST_LAUNCH_FAIL: "1" });
  assert.equal(failed.status, 1, failed.output);
  assert.match(failed.output, /could not launch browser/);
  passes("measured");
});

test("a failed run removes the pass of its inputs", (context) => {
  const { run, passes } = checkout(context);
  passes("measured");
  const failed = run(["--fresh"], { TEST_FAIL: "1" });
  assert.equal(failed.status, 1, failed.output);
  passes("measured");
  passes("reused");

  // Only the browser knows that it changed. The baseline is of the old one.
  const other = run([], { TEST_BROWSER: "2.0" });
  assert.equal(other.status, 1, other.output);
  assert.match(other.output, /The earlier pass has another browser/);
  passes("measured");
});

test("a run whose inputs change while it measures gives no reusable pass", (context) => {
  const { read, write, passes } = checkout(context);
  const file = "server/api.ts";
  const original = read(file);
  const output = passes("measured", { env: { TEST_EDIT: file } });
  assert.match(output, /no later run reuses it/);
  passes("measured", { reason: "the state after the run" });
  write(file, original);
  passes("measured", { reason: "the state before the run" });
});

test("an input without a hash stops reuse", (context) => {
  const { root, passes } = checkout(context);
  passes("measured");
  // Git lists only the directory of a nested repository.
  execFileSync("git", ["init", "-q", path.join(root, "nested")]);
  writeFileSync(path.join(root, "nested/file.ts"), "export {};");
  assert.match(passes("measured"), /No hash for: nested/);
  passes("measured");
});

test("a damaged record is not a pass", (context) => {
  const { root, read, write, passes } = checkout(context);
  const file = ".cache/render-benchmark/passes.json";
  const flags = reviewLines(passes("measured"));
  const records = JSON.parse(read(file)) as { flags: unknown[] }[];
  write(file, JSON.stringify(records.map((pass) => ({ ...pass, flags: [] }))));
  assert.deepEqual(reviewLines(passes("measured")), flags);
  appendFileSync(path.join(root, file), "]");
  assert.match(passes("measured"), /Ignoring the damaged/);
  passes("reused");
});

test("a hosted run measures its exact commit and leaves local passes alone", (context) => {
  const { read, commit, passes } = checkout(context);
  const file = ".cache/render-benchmark/passes.json";
  passes("measured");
  const local = read(file);
  const head = commit("Change the page");
  const hosted = { args: ["--hosted"] };
  passes("measured", hosted);
  passes("measured", hosted);
  assert.equal(read(file), local);
  const evidence = JSON.parse(
    read(".cache/render-benchmark/passed.json"),
  ) as Record<string, unknown>;
  assert.equal(evidence.runner, "hosted");
  assert.equal(evidence.head, head);
});
