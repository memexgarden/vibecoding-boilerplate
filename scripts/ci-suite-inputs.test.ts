import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readGitEntries, type ProjectCiInputs } from "./ci-inputs.ts";
import { suiteKeys } from "./ci-suite-inputs.ts";

const directory = "client/src/features/example/tests/";
const unit = directory + "sort.unit.test.ts";
const app = directory + "panel.test.tsx";
const shared = directory + "shared.ts";
const child = directory + "child.ts";
const other = directory + "other.ts";
const files = {
  [unit]: 'import "./parent.js"; import "./shared";',
  [directory + "parent.ts"]: 'export * from "./child.js";',
  [child]: 'import "./parent";',
  [app]: 'import("./shared");',
  [shared]: "",
  [other]: "",
  "common/src/version.ts": "",
  "scripts/ci-suite-inputs.ts": "",
  "scripts/check-app-test-inputs.ts": "",
  "pnpm-lock.yaml": "",
  "new-setting.json": "",
};

function changed(
  source: Record<string, string>,
  target: string,
  project: ProjectCiInputs = {},
) {
  const keys = (edit: string) =>
    suiteKeys(
      Object.keys(source).map((file) => ({
        file,
        mode: "100644",
        sha: file === edit ? "new" : "old",
      })),
      project,
      (file) => source[file]!,
    );
  const before = keys("");
  const after = keys(target);
  return [before["unit-key"] !== after["unit-key"], before.key !== after.key];
}

test("a test edit or a private helper edit invalidates only its Vitest suite", () => {
  assert.deepEqual(changed(files, unit), [true, false]);
  assert.deepEqual(changed(files, app), [false, true]);
  assert.deepEqual(changed(files, child), [true, false]);
  for (const name of [
    shared,
    other,
    "common/src/version.ts",
    "scripts/ci-suite-inputs.ts",
    "scripts/check-app-test-inputs.ts",
    "pnpm-lock.yaml",
    "new-setting.json",
  ]) {
    assert.deepEqual(changed(files, name), [true, true], name);
  }
});

test("shared imports, literal paths, unclaimed helpers and explicit includes keep both keys sensitive", () => {
  for (const [from, code] of [
    [app, 'import "@/features/example/tests/child";'],
    [app, 'import text from "./child.ts?raw";'],
    [app, 'import("@/features/example/tests/child.js?url#asset");'],
    [app, `readFileSync("${child}");`],
    [other, 'import "./child.js";'],
    [app, 'import "./sort.unit.test";'],
  ] as const) {
    assert.deepEqual(
      changed({ ...files, [from]: code }, child),
      [true, true],
      code,
    );
  }
  assert.deepEqual(
    changed(files, child, { include: { appTests: [directory] } }),
    [true, true],
  );
});

test("literal filenames with query or fragment characters still affect their readers", () => {
  for (const name of ["issue#123.test.ts", "case?raw.test.ts"]) {
    const file = directory + name;
    const source = {
      ...files,
      [unit]: `readFileSync("${file.slice("client/".length)}");`,
      [file]: "",
    };
    assert.deepEqual(changed(source, file), [true, true], name);
  }
});

test("every tracked Vitest entry changes its own key", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const tests = readGitEntries(root).filter(({ file }) =>
    /^client\/src\/.*\.test\.tsx?$/.test(file),
  );
  const before = suiteKeys(tests, {}, () => "");
  for (const entry of tests) {
    const after = suiteKeys(
      tests.filter((item) => item !== entry),
      {},
      () => "",
    );
    const key = /\.unit\.test\.tsx?$/.test(entry.file) ? "unit-key" : "key";
    assert.notEqual(before[key], after[key], entry.file);
  }
});

const text = (file: string) =>
  readFileSync(new URL("../" + file, import.meta.url), "utf8");

test("hosted CI finds and saves both markers, and partial hits select complementary projects", () => {
  const workflow = text(".github/workflows/ci.yml");
  const action = text(".github/actions/find-markers/action.yml");
  const lookup = text("scripts/ci-main-markers.sh");
  for (const [suite, folder, output] of [
    ["app", "ci", "key"],
    ["unit", "unit", "unit-key"],
  ] as const) {
    assert.ok(
      workflow.includes(
        suite + "-key: ${{ steps.key.outputs." + output + " }}",
      ),
    );
    assert.ok(
      action.includes(
        "path: ." +
          folder +
          "-passed\n        key: ${{ inputs." +
          suite +
          "-key }}",
      ),
    );
    assert.ok(
      lookup.includes(`lookup ${suite}-found "$${suite.toUpperCase()}_KEY"`),
    );
    assert.ok(
      workflow.includes(
        "path: ." +
          folder +
          "-passed\n          key: ${{ needs.plan.outputs." +
          output +
          " }}",
      ),
    );
  }
  assert.match(
    workflow,
    /if: .*outputs\.passed != 'true' \|\| needs\.plan\.outputs\.unit-passed != 'true'/,
  );
  assert.match(
    workflow,
    /if \[\[ "\$APP_PASSED" == true \]\]; then\s+pnpm --filter client run test:shard --project=unit\s+elif \[\[ "\$UNIT_PASSED" == true \]\]; then\s+pnpm --filter client run test:shard --project='!unit' --shard=/,
  );
});
