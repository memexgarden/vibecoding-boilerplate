import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  addToStore,
  branchStore,
  copyScreens,
  storedScreens,
} from "./ui-screens-store.ts";

async function folder(context: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "screens-store-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function addScreen(directory: string, stem: string, route: string) {
  const file = `${stem}.desktop.light.png`;
  await writeFile(path.join(directory, file), stem);
  await writeFile(
    path.join(directory, `${stem}.json`),
    JSON.stringify({ route, results: [{ file }] }),
  );
}

const capture = {
  kind: "before" as const,
  commit: "abc123",
  changes: true,
  capturedAt: "2026-01-01T00:00:00.000Z",
};

test("keeps the store of a branch in one folder for each branch", () => {
  assert.equal(
    branchStore("/repo", "fix/notes-gap").directory,
    "/repo/.cache/ui-screens/fix%2Fnotes-gap",
  );
});

test("stores each screen with the commit it was taken on", async (context) => {
  const root = await folder(context);
  const from = await folder(context);
  await addScreen(from, "notes", "/notes");
  const store = branchStore(root, "fix/notes-gap");
  assert.deepEqual(await addToStore(store, from, capture), ["notes"]);
  const screens = await storedScreens(store);
  assert.deepEqual([...screens.keys()], ["notes"]);
  assert.deepEqual(screens.get("notes")?.capture, capture);
  assert.equal(
    await readFile(
      path.join(store.directory, "notes.desktop.light.png"),
      "utf8",
    ),
    "notes",
  );
});

test("adds only the screens that the filter keeps", async (context) => {
  const root = await folder(context);
  const from = await folder(context);
  await addScreen(from, "notes", "/notes");
  await addScreen(from, "login", "/login");
  const store = branchStore(root, "fix/notes-gap");
  await addToStore(store, from, capture, (stem) => stem === "login");
  assert.deepEqual([...(await storedScreens(store)).keys()], ["login"]);
});

test("writes where a copied screen came from into its JSON", async (context) => {
  const from = await folder(context);
  const to = await folder(context);
  await addScreen(from, "notes", "/notes");
  await copyScreens(from, to, () => ({ before: { origin: "stored" } }));
  const screen = JSON.parse(
    await readFile(path.join(to, "notes.json"), "utf8"),
  ) as { route: string; before: { origin: string } };
  assert.equal(screen.route, "/notes");
  assert.equal(screen.before.origin, "stored");
});

test("adds to the JSON of a screen in its own folder", async (context) => {
  const directory = await folder(context);
  await addScreen(directory, "notes", "/notes");
  await copyScreens(directory, directory, () => ({ before: { origin: "x" } }));
  const screen = JSON.parse(
    await readFile(path.join(directory, "notes.json"), "utf8"),
  ) as { before: { origin: string } };
  assert.equal(screen.before.origin, "x");
});
