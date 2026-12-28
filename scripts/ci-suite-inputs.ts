// Hosted CI can run the Vitest projects separately. Local checks still run
// test:app as one command and use the combined key in ci-inputs.ts.
import { appendFileSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractRuntimeSpecifiers,
  resolveSpecifier,
} from "./check-app-test-inputs.ts";
import {
  cacheKeysFromHashes,
  hashJobInputs,
  loadProjectCiInputs,
  matchesJobInput,
  matchesRule,
  readGitEntries,
  type ProjectCiInputs,
  type StageEntry,
} from "./ci-inputs.ts";

const vitest = /^client\/src\/.*\.test\.tsx?$/;
const helper = /^client\/src\/features\/[^/]+\/tests\/.*\.tsx?$/;
const setup = "client/src/features/core/tests/global-setup.ts";

// Start with the shared inputs. Only the two projects' test files and
// helpers in the client test directories can leave a key. Follow imports,
// re-exports and literal paths (including reads of a file as test data).
export function suiteKeys(
  entries: readonly StageEntry[],
  project: ProjectCiInputs,
  read: (file: string) => string,
) {
  const tracked = new Set(entries.map(({ file }) => file));
  const regular = new Set(
    entries
      .filter(({ mode }) => mode.startsWith("100"))
      .map(({ file }) => file),
  );
  const app = new Set<string>();
  const unit = new Set<string>();
  const helpers: string[] = [];
  for (const { file, mode } of entries) {
    if (!matchesJobInput("appTests", file, project)) {
      continue;
    }
    if (
      mode.startsWith("100") &&
      !project.include?.appTests?.some((rule) => matchesRule(rule, file))
    ) {
      if (vitest.test(file)) {
        (/\.unit\.test\.tsx?$/.test(file) ? unit : app).add(file);
        continue;
      }
      if (helper.test(file) && file !== setup) {
        helpers.push(file);
        continue;
      }
    }
    app.add(file);
    unit.add(file);
  }

  const references = new Map<string, Set<string>>();
  function targets(file: string) {
    const cached = references.get(file);
    if (cached) {
      return cached;
    }
    const found = new Set<string>();
    references.set(file, found);
    if (!regular.has(file) || !/\.[cm]?[jt]sx?$/.test(file)) {
      return found;
    }
    const source = read(file);
    const names = new Set(extractRuntimeSpecifiers(source));
    for (const [, name] of source.matchAll(/["'`]([^"'\s`]+)["'`]/g)) {
      if (name) {
        names.add(name);
      }
    }
    // A literal file name can contain "?" or "#". Keep it as well as
    // the path Vite loads through imports such as "./file.ts?raw".
    for (const specifier of names) {
      names.add(specifier.replace(/[?#].*$/, ""));
    }
    for (const name of names) {
      const target = resolveSpecifier(file, name, tracked);
      if (target) {
        found.add(target);
      }
      if (tracked.has(name)) {
        found.add(name);
      }
      if (tracked.has("client/" + name)) {
        found.add("client/" + name);
      }
    }
    return found;
  }

  function follow(files: Set<string>) {
    // Set iteration visits newly added dependencies once, including cycles.
    for (const file of files) {
      for (const target of targets(file)) {
        if (matchesJobInput("appTests", target, project)) {
          files.add(target);
        }
      }
    }
  }
  follow(app);
  follow(unit);
  // A helper with no known owner could be loaded dynamically. Keep it
  // and its dependencies in both keys until a suite claims it.
  for (const file of helpers) {
    if (!app.has(file) && !unit.has(file)) {
      app.add(file);
      unit.add(file);
    }
  }
  follow(app);
  follow(unit);
  const hash = (files: Set<string>) =>
    hashJobInputs(
      entries.filter(({ file }) => files.has(file)),
      project,
    ).appTests;
  return {
    ...cacheKeysFromHashes(hashJobInputs(entries, project)),
    key: `ci-passed-${hash(app)}`,
    "unit-key": `unit-passed-${hash(unit)}`,
  };
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const root = process.cwd();
  const keys = suiteKeys(
    readGitEntries(root),
    loadProjectCiInputs(root),
    (file) => readFileSync(path.join(root, file), "utf8"),
  );
  const lines = Object.entries(keys)
    .map(([name, value]) => `${name}=${value}\n`)
    .join("");
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, lines);
  } else {
    process.stdout.write(lines);
  }
}
