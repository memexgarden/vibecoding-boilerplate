import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveSpecifier } from "./check-app-test-inputs.ts";
import { inspectTestSource } from "../client/build/test-source.ts";

type Group = "unit" | "database" | "browser";

function requiredGroups(
  root: string,
  files: string[],
  tracked: ReadonlySet<string>,
  databaseFixture: (specifier: string) => boolean,
) {
  const parents = new Map<string, string[]>();
  const browser = new Set<string>();
  const database = new Set<string>();
  const waits = new Map<string, number[]>();
  const entries = new Set(files);
  const modules = new Set(files);
  for (const file of modules) {
    if (!/\.[cm]?[jt]sx?$/.test(file)) {
      continue;
    }
    const source = readFileSync(path.join(root, file), "utf8");
    const inspected = inspectTestSource(file, source, entries.has(file));
    if (inspected.waits.length) {
      waits.set(file, inspected.waits);
    }
    for (const spec of inspected.imports) {
      if (
        /^(?:@playwright\/test|playwright(?:-core)?|puppeteer)(?:\/|$)/.test(
          spec,
        )
      ) {
        browser.add(file);
      }
      if (
        /^(?:@supabase\/lite|@electric-sql\/pglite|server\/testing)(?:\/|$)/.test(
          spec,
        ) ||
        databaseFixture(spec)
      ) {
        database.add(file);
      }
      if (spec === "server/testing") {
        continue;
      }
      const target = resolveSpecifier(
        file,
        spec.replace(/^~\//, "@/"),
        tracked,
      );
      if (!target) {
        continue;
      }
      modules.add(target);
      const list = parents.get(target) ?? [];
      list.push(file);
      parents.set(target, list);
    }
  }
  // Propagate back through shared helpers, including cycles, once per resource.
  for (const users of [browser, database]) {
    for (const file of users) {
      for (const parent of parents.get(file) ?? []) {
        users.add(parent);
      }
    }
  }
  const groups = new Map<string, Group>();
  for (const file of files) {
    groups.set(
      file,
      browser.has(file) ? "browser" : database.has(file) ? "database" : "unit",
    );
  }
  return { groups, waits };
}

export function checkStructure(
  root: string,
  tracked: ReadonlySet<string>,
  scheduled: ReadonlyMap<string, Group>,
  waits: Record<string, number> = {},
  databaseFixture: (specifier: string) => boolean = () => false,
) {
  const errors: string[] = [];
  const resources = requiredGroups(
    root,
    [...scheduled.keys()],
    tracked,
    databaseFixture,
  );
  for (const [file, group] of scheduled) {
    const required = resources.groups.get(file);
    if (group === "unit" && required === "database") {
      errors.push(
        file +
          " loads database fixtures. Use an application test or separate the helper.",
      );
    }
    if (group !== "browser" && required === "browser") {
      errors.push(
        file + " loads a browser. Use a browser test or separate the helper.",
      );
    }
    const lines = resources.waits.get(file) ?? [];
    if (lines.length > (waits[file] ?? 0)) {
      errors.push(
        file +
          " lines " +
          lines.join(", ") +
          ": wait for an observable result instead of a fixed delay",
      );
    }
  }
  return errors;
}

export function templateGroups(files: ReadonlySet<string>) {
  const scheduled = new Map<string, Group>();
  for (const file of files) {
    if (/^client\/src\/.*\.test\.tsx?$/.test(file)) {
      scheduled.set(
        file,
        /\.unit\.test\.tsx?$/.test(file) ? "unit" : "database",
      );
    }
    if (/^client\/src\/features\/.*\.spec\.ts$/.test(file)) {
      scheduled.set(file, "browser");
    }
  }
  return scheduled;
}

if (import.meta.main) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const files = new Set(
    execFileSync("git", ["ls-files", "-z"], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 1 << 28,
    })
      .split("\0")
      .filter(Boolean),
  );
  const errors = checkStructure(root, files, templateGroups(files));
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  }
}
