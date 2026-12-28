import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { ripsawPath } from "./dev-slot-ripsaw.ts";

const cli = fileURLToPath(new URL("./dev-slot.ts", import.meta.url));

test(
  "an installed Ripsaw runs a nested command once without logging arguments",
  {
    skip: process.platform === "win32",
  },
  (t) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "schedule-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const log = path.join(dir, "calls");
    writeFileSync(
      path.join(dir, "ripsaw"),
      `#!/bin/sh
echo "$@" >> "$TRACE"
test "$1" = run || exit 99
while [ "$1" != -- ]; do shift; done
shift
export RIPSAW_ACTIVE=1
exec "$@"
`,
      { mode: 0o755 },
    );
    const env = {
      PATH: dir + path.delimiter + "/usr/bin:/bin",
      TRACE: log,
      npm_lifecycle_event: "check:types",
    };
    assert.equal(ripsawPath({ ...env, CI: "true" }), undefined);
    assert.equal(ripsawPath({ ...env, DEV_SLOT_BYPASS: "1" }), undefined);
    assert.equal(ripsawPath({ PATH: "" }), undefined);
    const binary = path.join(dir, "ripsaw");
    assert.equal(
      ripsawPath({ PATH: [binary, dir].join(path.delimiter) }),
      binary,
    );
    // Linux limits one argument to 128 KiB. The emoji has two UTF-16 units.
    const long = Array.from({ length: 5 }, () => "x🙂".repeat(20_000));
    const result = spawnSync(
      process.execPath,
      [
        cli,
        "run",
        "--max-minutes",
        "90",
        "--",
        process.execPath,
        cli,
        "run",
        "--",
        process.execPath,
        "-e",
        `
          const [, first, ...rest] = process.argv;
          const left = Object.keys(process.env).filter((name) => name.startsWith("DEV_SLOT_ARGV"));
          const same = rest.length === 5 && rest.every((text) => text === "x🙂".repeat(20_000));
          console.log(first, same, left.length, process.env.RIPSAW_ACTIVE);
          process.exit(17);
        `,
        "private value",
        ...long,
      ],
      { cwd: dir, env, encoding: "utf8", timeout: 15000 },
    );
    assert.equal(result.status, 17, result.stderr);
    assert.equal(result.stdout.trim(), "private value true 0 1");
    const calls = readFileSync(log, "utf8").trim();
    assert.match(calls, /^run -j [^ ]+:check-types -t 5400s -- /);
    assert.doesNotMatch(calls, /private value|x🙂|\n/);
  },
);

test(
  "a script can limit how many of its jobs run at one time",
  { skip: process.platform === "win32" },
  (t) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "schedule-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(
      path.join(dir, "ripsaw"),
      `#!/bin/sh
echo "$@"
while [ "$1" != -- ]; do shift; done
shift
RIPSAW_ACTIVE=1 exec "$@"
`,
      { mode: 0o755 },
    );
    const module = new URL("./dev-slot.ts", import.meta.url).href;
    const schedule = (env: Record<string, string> = {}) =>
      spawnSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `
            import { scheduleScript } from ${JSON.stringify(module)};
            scheduleScript("phones", { maxJobs: 1 });
            console.log("started", Object.keys(process.env).filter((name) => name.startsWith("DEV_SLOT_LIMITED")).length);
          `,
        ],
        {
          cwd: dir,
          env: { PATH: `${dir}${path.delimiter}/usr/bin:/bin`, ...env },
          encoding: "utf8",
        },
      );
    const own = schedule();
    const insideOther = schedule({ RIPSAW_ACTIVE: "1" });
    const bypassed = schedule({ RIPSAW_ACTIVE: "1", DEV_SLOT_BYPASS: "1" });

    assert.equal(own.status, 0, own.stderr);
    assert.match(
      own.stdout,
      /^run -j [^ ]+:phones -t 3600s --max-job 1 -- .*\nstarted 0\n$/,
    );
    assert.equal(insideOther.status, 1);
    assert.match(
      insideOther.stderr,
      /Start "phones" outside other Ripsaw jobs/,
    );
    assert.equal(insideOther.stdout, "");
    assert.equal(bypassed.stdout, "started 0\n", bypassed.stderr);
  },
);
