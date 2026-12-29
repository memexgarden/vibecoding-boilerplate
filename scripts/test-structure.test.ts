import { inspectTestSource } from "../client/build/test-source.ts";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { checkStructure, templateGroups } from "./check-test-structure.ts";

test("follow runtime fixtures through aliases, cycles and type-only imports", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "test-groups-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = new Set<string>();
  const add = (name: string, source: string) => {
    const file = "client/src/features/" + name;
    files.add(file);
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), source);
  };
  add("a.ts", 'export * from "./b.js";');
  add("b.ts", 'import "./a"; import("server/testing");');
  add("data.unit.test.ts", 'import "@/features/a";');
  add("page.test.tsx", 'import "./fixture";');
  add("fixture/index.ts", 'import "../b"; require("playwright");');
  add(
    "light.unit.test.tsx",
    'import type { Page } from "playwright"; // import "./b"',
  );
  add("app.test.ts", 'import "./a";');
  add("browser.spec.ts", 'import "./fixture";');
  const groups = templateGroups(files);
  assert.equal(groups.size, 5);
  assert.equal(groups.get("client/src/features/light.unit.test.tsx"), "unit");
  assert.equal(groups.get("client/src/features/app.test.ts"), "database");
  assert.equal(groups.get("client/src/features/browser.spec.ts"), "browser");
  const errors = checkStructure(root, files, groups).toSorted();
  assert.equal(errors.length, 2);
  assert.match(errors[0]!, /data.unit.test.ts loads database/);
  assert.match(errors[1]!, /page.test.tsx loads a browser/);
});

test("fixed waits require a clock-specific reason", () => {
  assert.deepEqual(
    inspectTestSource(
      "test.ts",
      [
        "await page.waitForTimeout(100);",
        "await new Promise<void>(resolve => setTimeout(resolve, 1_000));",
        "// test-clock: the lock must expire",
        "await sleep(50);",
        "await delay(0);",
        'await page.waitForSelector("button");',
        'const example = "await sleep(50)";',
        "// await delay(50);",
        "await setTimeout(100);",
        "await new Promise((resolve) => { setTimeout(resolve, 5); });",
        "await test.setTimeout(30_000);",
      ].join("\n"),
      true,
    ).waits,
    [1, 2, 9, 10],
  );
});

test("ignore type queries and follow literal dynamic imports", () => {
  const source =
    'type Fixture=import("server/testing").T; import(`playwright`); require("./foo");';
  assert.deepEqual(
    [...inspectTestSource("x.ts", source, false).imports],
    ["playwright", "./foo"],
  );
});

test("empty value clauses load the module and empty type clauses do not", () => {
  const source =
    'import type {} from "types"; export type {} from "other-types"; import {} from "helper"; export {} from "playwright";';
  assert.deepEqual(
    [...inspectTestSource("x.ts", source, false).imports],
    ["helper", "playwright"],
  );
});

test("check timer imports without treating ambient declarations as runtime", () => {
  const source = [
    'declare module "virtual:browser" { export * from "@playwright/test"; }',
    'import * as timers from "node:timers/promises";',
    'import {setTimeout as pause} from "timers/promises";',
    "await timers.setTimeout(300);",
    "await pause(300);",
    "await test.setTimeout(300);",
  ].join("\n");
  const { imports, waits } = inspectTestSource("timer.ts", source, true);
  assert.deepEqual([...imports], ["node:timers/promises", "timers/promises"]);
  assert.deepEqual(waits, [4, 5]);
});
