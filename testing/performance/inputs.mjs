// Identifies everything that can change a measurement, so that a local pass
// stays valid across commits, and only while a new run would measure the same.
// The registered paths alone cannot do this. They select when to measure, and
// leave out the backend, the toolchain and the files that Git ignores.
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
} from "node:fs";
import { release } from "node:os";
import { dirname, join } from "node:path/posix";
import process from "node:process";
import { git, lines, pathspecs } from "./project.mjs";

// No build or server reads these. Each other file counts, because a project
// can import it from its build configuration or its registration. A file that
// the registration includes counts also when it is in this list.
const UNRELATED = [
  ".agents/",
  ".beads/",
  ".claude/",
  ".codex/",
  ".github/",
  ".vscode/",
  ".zed/",
  "docs/",
  "lint/",
  "optional-features/",
  "workflows/",
  "*.test.ts",
  "*.test.tsx",
  "*.spec.ts",
].map((entry) => ":(exclude)" + entry);
const ROOT_DOCUMENTS = ":(exclude,glob)*.md";

// The variables that Node, Vite and Playwright read. A registration names the
// other ones that its build or its app reads in `environment`.
const VARIABLE =
  /^(?:VITE_.*|PLAYWRIGHT_.*|BUILD_.*|NODE_ENV|NODE_OPTIONS|E2E_APP_ROOT|BROWSERSLIST.*|CI|TZ|LANG|LC_ALL)$/;
const ENV_FILE = /^\.env(?:\.|$)/;
// pnpm writes the lockfile of the installed packages here. It differs from
// pnpm-lock.yaml after a checkout without an install.
const INSTALLED = "node_modules/.pnpm/lock.yaml";

const sha = (content) => createHash("sha256").update(content).digest("hex");
const list = (...specs) =>
  lines(
    git(
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
      "--",
      ...specs,
    ),
  );

// Vite reads these files, and Git usually ignores them.
function envFiles(files) {
  return [...new Set([".", ...files.map((file) => dirname(file))])]
    .filter((directory) => existsSync(directory))
    .flatMap((directory) =>
      readdirSync(directory)
        .filter((name) => ENV_FILE.test(name))
        .map((name) => join(directory, name)),
    );
}

// Reads the working tree and not the index, so a commit of measured changes
// keeps the key. Returns null for a deleted file, and undefined for a
// directory, such as a submodule, or a pipe, whose content has no hash here.
function fileState(file) {
  const entry = lstatSync(file, { throwIfNoEntry: false });
  if (!entry) {
    return null;
  }
  const link = entry.isSymbolicLink() ? readlinkSync(file) : null;
  const target = statSync(file, { throwIfNoEntry: false });
  if (!target) {
    return [link];
  }
  return target.isFile()
    ? [link, (target.mode & 0o111) !== 0, sha(readFileSync(file))]
    : undefined;
}

/**
 * The key of the current inputs. It is null when `unknown` names inputs whose
 * state has no hash. Then no pass can stand for a new run.
 */
export function measurementKey(project) {
  const listed = [
    ...list(...pathspecs(project)),
    ...list(".", ...UNRELATED, ROOT_DOCUMENTS),
  ];
  const files = [...new Set([...listed, ...envFiles(listed)])].toSorted();
  const unknown = [];
  const states = [];
  for (const file of files) {
    const state = fileState(file);
    if (state === undefined) {
      unknown.push(file);
    } else if (state) {
      states.push([file, ...state]);
    }
  }
  const installed = fileState(INSTALLED);
  if (!installed) {
    unknown.push(INSTALLED);
  }
  if (unknown.length) {
    return { key: null, unknown };
  }
  const variables = Object.entries(process.env)
    .filter(
      ([name]) => VARIABLE.test(name) || project.environment?.includes(name),
    )
    .toSorted(([a], [b]) => (a < b ? -1 : 1));
  const machine = [process.version, process.platform, process.arch, release()];
  return {
    key: sha(JSON.stringify([states, installed, variables, machine])),
    unknown,
  };
}
