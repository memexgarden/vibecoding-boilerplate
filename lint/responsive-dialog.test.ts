import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { lint, lintDirectory, oxlint } from "./lint-fixture.ts";

const notes = (name: string) => `client/src/features/notes/ui/${name}.tsx`;
const only = (problems: string[]) =>
  problems
    .filter((problem) => problem.endsWith("stack(responsive-dialog)"))
    .map((problem) => problem.split(":")[0]);
const RAW = 'import { Dialog } from "../../core/ui/coss/dialog.js";\n';

const rawDialogs = (file: string) => ({
  rawDialogs: [{ file, reason: "An old page." }],
});

/** A project with `lint/`, its `lint.project.json`, and the given files. */
async function project(
  context: TestContext,
  options: object,
  files: Record<string, string>,
) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "lint-dialog-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  await cp(lintDirectory, path.join(directory, "lint"), { recursive: true });
  for (const [file, text] of Object.entries({
    ...files,
    "lint.project.json": JSON.stringify(options),
    "oxlintrc.json": JSON.stringify({
      plugins: [],
      categories: { correctness: "off" },
      jsPlugins: ["./lint/stack-plugin.ts"],
      rules: { "stack/responsive-dialog": "error" },
    }),
  })) {
    await mkdir(path.dirname(path.join(directory, file)), { recursive: true });
    await writeFile(path.join(directory, file), text);
  }
  const { status, stdout, stderr } = spawnSync(
    oxlint,
    ["-c", "oxlintrc.json", "-f", "unix", "client"],
    { cwd: directory, encoding: "utf8" },
  );
  return { status, output: stdout + stderr };
}

test("stops each way to reach the stock dialog and the stock drawer popup", async (context) => {
  const refused = {
    alias: 'import { DialogTitle } from "@/features/core/ui/coss/dialog";',
    dialog: RAW,
    dynamic: 'export const load = () => import("../../core/ui/coss/dialog");',
    drawer: 'import { Drawer } from "../../core/ui/coss/drawer.js";',
    "drawer-all": 'export * from "../../core/ui/coss/drawer.js";',
    "drawer-dynamic":
      'export const load = () => import("../../core/ui/coss/drawer.js");',
    "drawer-namespace": 'import * as Parts from "../../core/ui/coss/drawer";',
    "drawer-popup":
      'import { DrawerMenu, DrawerPopup as Popup } from "../../core/ui/coss/drawer.js";',
    "drawer-reexport":
      'export { Drawer as Sheet } from "../../core/ui/coss/drawer.js";',
    reexport: 'export { Dialog } from "../../core/ui/coss/dialog.js";',
    require: 'const parts = require("../../core/ui/coss/dialog.js");',
    type: 'import type { Dialog } from "../../core/ui/coss/dialog.js";',
    "type-query":
      'export type Parts = typeof import("../../core/ui/coss/dialog.js");',
  };
  const problems = await lint(
    context,
    Object.fromEntries(
      Object.entries(refused).map(([name, source]) => [notes(name), source]),
    ),
  );

  assert.deepEqual(only(problems), Object.keys(refused).map(notes).toSorted());
});

test("permits other drawer parts, the shared dialog, shared parts, the gallery, and tests", async (context) => {
  const problems = await lint(context, {
    [notes("menu")]:
      'import { DrawerMenu } from "../../core/ui/coss/drawer.js";\nexport { DrawerMenuItem } from "../../core/ui/coss/drawer.js";\n',
    [notes("page")]:
      'import { Dialog } from "../../core/ui/registry/responsive-dialog/responsive-dialog.js";\n',
    [notes("local")]: 'import { Dialog } from "./dialog.js";\n',
    "client/src/features/notes/ui/page.test.tsx": RAW,
    "client/src/features/core/ui/coss/command.tsx":
      'import { Dialog } from "./dialog.js";\n',
    "client/src/features/component-library/ui/overlays.tsx": RAW,
    ...Object.fromEntries(
      ["registry", "project-registry", "components"].map((folder) => [
        `client/src/features/core/ui/${folder}/part.tsx`,
        'import { Dialog } from "../coss/dialog.js";\n',
      ]),
    ),
  });

  assert.deepEqual(only(problems), []);
});

test("names the template's dialog, or the dialog of the project", async (context) => {
  const files = { [notes("page")]: RAW };

  assert.match(
    (await project(context, {}, files)).output,
    /Import the dialog from '@\/features\/core\/ui\/registry\/responsive-dialog\/responsive-dialog'/,
  );
  assert.match(
    (
      await project(
        context,
        { responsiveDialog: "@/features/core/ui/components/own-dialog" },
        files,
      )
    ).output,
    /Import the dialog from '@\/features\/core\/ui\/components\/own-dialog'/,
  );
});

test("permits a listed file, and stops an entry that nothing needs", async (context) => {
  const used = await project(context, rawDialogs(notes("old")), {
    [notes("old")]: RAW,
  });
  assert.equal(used.status, 0, used.output);

  const shared = "client/src/features/core/ui/registry/part.tsx";
  for (const [file, source] of [
    [notes("old"), "export const page = 1;\n"],
    [shared, 'import { Dialog } from "../coss/dialog.js";\n'],
  ] as const) {
    const unused = await project(context, rawDialogs(file), { [file]: source });
    assert.notEqual(unused.status, 0);
    assert.match(
      unused.output,
      new RegExp(`lists ${file}, which needs no exception`),
    );
  }

  const deleted = await project(context, rawDialogs(notes("old")), {
    [notes("page")]: "export const page = 1;\n",
  });
  assert.notEqual(deleted.status, 0);
  assert.match(deleted.output, /old\.tsx, which does not exist/);
});

test("refuses an exception with no reason and a dialog path that is no text", async (context) => {
  const files = { [notes("page")]: "export const page = 1;\n" };

  assert.match(
    (
      await project(
        context,
        { rawDialogs: [{ file: notes("page"), reason: " " }] },
        files,
      )
    ).output,
    /each entry of "rawDialogs" must have "file" and a "reason"/,
  );
  assert.match(
    (await project(context, { responsiveDialog: ["dialog"] }, files)).output,
    /"responsiveDialog" must be an import path/,
  );
});
