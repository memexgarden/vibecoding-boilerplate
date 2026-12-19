// Takes the screenshots and measurements that the `ui-review` skill reads.
//
//   pnpm run ui:screens [--name <name>] [--route <route>]... [--ref <commit>]
//   pnpm run ui:screens --before [--route <route>]...
//   pnpm run ui:screens --prune
//
// - Each `*.screens.ts` file in `client/src/features` lists the screens of
//   its feature, and seeds fake rows in the test backend first. The app runs
//   on the browser-test harness, so no real database is read.
// - `--route` takes only the screens of that route pattern, such as
//   `/notes/:noteId`. With no `--route`, it takes each screen.
// - `--ref` takes the screens of another commit, such as a baseline, in a
//   temporary worktree. That commit must have this script. A route that the
//   branch's before store has (see `ui-screens-store.ts`) comes from the
//   store, and the base runs only for the other routes.
// - `--before` takes the screens of this checkout, before a fix, into the
//   branch's before store. `--prune` removes the stores of merged or closed
//   branches.
// - The files go to `client/.browser-test/screens/<name>/`. Git ignores
//   that directory. The default name is `current`, or the `--ref` with each
//   "/" as "-".
// - `--dry-run` prints the plan as JSON and runs nothing.
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { checkScreenCoverage } from "./ui-screens-coverage.ts";
import {
  addToStore,
  branchStore,
  containsCommit,
  copyScreens,
  pruneStores,
  storedScreens,
  type BeforeStore,
} from "./ui-screens-store.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const SCREENS = "client/.browser-test/screens";

const { values } = parseArgs({
  options: {
    name: { type: "string" },
    route: { type: "string", multiple: true, default: [] },
    ref: { type: "string" },
    before: { type: "boolean", default: false },
    prune: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
  },
});

if (values.prune) {
  if (values["dry-run"]) {
    console.log(JSON.stringify({ prune: true }, null, 2));
  } else {
    await pruneStores(root, (line) => console.log(line));
  }
  process.exit(0);
}

if (values.before && values.ref) {
  console.error("--before takes this checkout, so it cannot have --ref.");
  process.exit(1);
}

const name =
  values.name ??
  values.ref?.replaceAll("/", "-") ??
  (values.before ? "before" : "current");
if (!/^\w[\w.-]*$/.test(name)) {
  console.error(
    `The name "${name}" must start with a letter or a digit, and have only letters, digits, ".", "_", and "-".`,
  );
  process.exit(1);
}

const outputDirectory = path.join(root, SCREENS, name);
const request = { outputDirectory, routes: values.route };
const captureCommands = [
  ["pnpm", "--filter", "server...", "run", "build"],
  [
    "pnpm",
    "--filter",
    "client",
    "exec",
    "playwright",
    "test",
    "-c",
    "playwright.screens.config.ts",
  ],
];

if (values["dry-run"]) {
  console.log(
    JSON.stringify(
      {
        request,
        ref: values.ref ?? null,
        before: values.before,
        capture: captureCommands,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

function git(...args: string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`Failed: git ${args.join(" ")}\n${result.stderr}`);
  }
  return result.stdout.trim();
}

/** The before store of the checked-out branch; none on a detached HEAD. */
function currentStore(): BeforeStore | undefined {
  const branch = git("rev-parse", "--abbrev-ref", "HEAD");
  return branch === "HEAD" ? undefined : branchStore(root, branch);
}

// Throws, not exits, so that `finally` removes the temporary worktree.
function run(command: string[], cwd: string): void {
  const [program = ""] = command;
  const result = spawnSync(program, command.slice(1), {
    cwd,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    throw new Error(`Failed: ${command.join(" ")}`);
  }
}

await rm(outputDirectory, { recursive: true, force: true });

try {
  if (values.ref) {
    await captureBefore(values.ref);
  } else {
    await capture(values.route);
  }
  await checkScreenCoverage(outputDirectory, values.route);
  if (values.before) {
    const store = currentStore();
    if (!store) {
      throw new Error("The before store needs a branch, not a detached HEAD.");
    }
    const stems = await addToStore(store, outputDirectory, {
      kind: "before",
      commit: git("rev-parse", "HEAD"),
      changes: git("status", "--porcelain") !== "",
      capturedAt: new Date().toISOString(),
    });
    console.log(
      `Stored ${stems.length} screens in ${path.relative(root, store.directory)}/`,
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

console.log(`The screens are in ${path.relative(root, outputDirectory)}/`);

/**
 * The screens of the base: each stored route from the branch's before store,
 * and the other routes from the base commit, which are then stored too. Each
 * JSON says where it came from in `before`. A detached HEAD has no store, so
 * the base gives each route, as before the store existed.
 */
async function captureBefore(ref: string): Promise<void> {
  const commit = git("rev-parse", "--verify", `${ref}^{commit}`);
  const store = currentStore();
  if (!store) {
    console.log(
      "No before store: HEAD is detached, so the base gives each route.",
    );
    await capture(values.route, commit);
    await markCapturedNow(commit);
    return;
  }
  const wanted = (route: string) =>
    values.route.length === 0 || values.route.includes(route);
  const stored = [...(await storedScreens(store))].filter(([, screen]) =>
    wanted(screen.route),
  );
  const storedRoutes = new Set(stored.map(([, screen]) => screen.route));
  const missing = values.route.filter((route) => !storedRoutes.has(route));
  if (values.route.length === 0 || missing.length > 0) {
    const routes = values.route.length === 0 ? [] : missing;
    await capture(routes, commit);
    await addToStore(
      store,
      outputDirectory,
      {
        kind: "base",
        commit,
        changes: false,
        capturedAt: new Date().toISOString(),
      },
      (stem) => !stored.some(([storedStem]) => storedStem === stem),
    );
    await markCapturedNow(commit);
  }
  const storedStems = new Set(stored.map(([stem]) => stem));
  await copyScreens(
    store.directory,
    outputDirectory,
    (screen) => ({
      before: {
        origin: "stored",
        ...screen.capture,
        // Taken on a branch that did not have this base yet.
        olderBase: screen.capture
          ? !containsCommit(root, screen.capture.commit, commit)
          : true,
      },
    }),
    (stem) => storedStems.has(stem),
  );
  for (const [stem, screen] of stored) {
    console.log(
      `${stem}: stored ${screen.capture?.kind ?? ""} screens, taken on ${screen.capture?.commit.slice(0, 10) ?? "an unknown commit"}`,
    );
  }
  if (missing.length > 0 || values.route.length === 0) {
    console.log(`Taken at ${commit.slice(0, 10)} now: the other screens.`);
  }
}

function markCapturedNow(commit: string): Promise<string[]> {
  return copyScreens(outputDirectory, outputDirectory, () => ({
    before: { origin: "captured now", commit },
  }));
}

async function capture(routes: string[], ref?: string): Promise<void> {
  if (ref) {
    const worktree = await mkdtemp(path.join(os.tmpdir(), "ui-screens-"));
    try {
      run(["git", "worktree", "add", "--detach", worktree, ref], root);
      run(["pnpm", "install", "--frozen-lockfile"], worktree);
      run(
        [
          "pnpm",
          "run",
          "ui:screens",
          "--name",
          name,
          ...routes.flatMap((route) => ["--route", route]),
        ],
        worktree,
      );
      await mkdir(path.dirname(outputDirectory), { recursive: true });
      await cp(path.join(worktree, SCREENS, name), outputDirectory, {
        recursive: true,
      });
    } finally {
      spawnSync("git", ["worktree", "remove", "--force", worktree], {
        cwd: root,
      });
      await rm(worktree, { recursive: true, force: true });
    }
  } else {
    // `client/src/features/core/tests/browser/screens.ts` reads this file.
    await mkdir(path.join(root, SCREENS), { recursive: true });
    await writeFile(
      path.join(root, SCREENS, "request.json"),
      `${JSON.stringify({ ...request, routes }, null, 2)}\n`,
    );
    for (const command of captureCommands) {
      run(command, root);
    }
  }
}
