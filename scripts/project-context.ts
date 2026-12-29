import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { startMemory } from "./project-memory.ts";

const childEnvironment: NodeJS.ProcessEnv = {
  PATH: process.env.PATH,
  HOME: homedir(),
  USERPROFILE: process.env.USERPROFILE,
  SystemRoot: process.env.SystemRoot,
  LANG: process.env.LANG,
  TMPDIR: process.env.TMPDIR,
  TEMP: process.env.TEMP,
  TMP: process.env.TMP,
};
function git(cwd: string, ...args: string[]) {
  return execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    env: childEnvironment,
  }).trimEnd();
}

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

function location(root: string, project: string) {
  const common = realpathSync(
    git(root, "rev-parse", "--path-format=absolute", "--git-common-dir"),
  );
  const id = hash(JSON.stringify([project, common]));
  return {
    common,
    directory: join(
      realpathSync(homedir()),
      ".local",
      "share",
      "project-context",
      id,
    ),
  };
}

function configure(project: string, entry: string) {
  const root = realpathSync(
    git(process.cwd(), "worktree", "list", "--porcelain", "-z")
      .split("\0")[0]!
      .slice(9),
  );
  const server = realpathSync(entry);
  const pkg = JSON.parse(
    readFileSync(join(dirname(server), "package.json"), "utf8"),
  );
  if (
    pkg.name !== "context-mode" ||
    pkg.version !== "2.2.25" ||
    server !== join(dirname(server), "server.mjs")
  ) {
    throw new Error("Use server.mjs from Context Mode 2.2.25");
  }
  const { directory } = location(root, project);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  // A worktree may disappear while its project is still configured.
  const files = ["project-context.ts", "project-memory.ts"];
  const sources = files.map((file) => join(import.meta.dirname, file));
  const runtime = join(
    directory,
    hash(sources.map((file) => readFileSync(file, "utf8")).join("\0")),
  );
  mkdirSync(runtime, { recursive: true, mode: 0o700 });
  writeFileSync(
    join(runtime, "package.json"),
    JSON.stringify({ type: "module" }),
  );
  for (const file of files) {
    copyFileSync(join(import.meta.dirname, file), join(runtime, file));
  }
  const args = [join(runtime, "project-context.ts"), root, project];
  return {
    "context-mode": {
      command: process.execPath,
      args: [...args, "index", server],
    },
    "smart-compaction": {
      command: process.execPath,
      args: [...args, "memory"],
    },
  };
}

function launch(root: string, project: string, mode: string, entry?: string) {
  const { directory, common } = location(root, project);
  if (dirname(import.meta.dirname) !== directory) {
    throw new Error("Project binding changed. Configure again.");
  }
  let tree = realpathSync(process.cwd());
  while (!existsSync(join(tree, ".git")) && dirname(tree) !== tree) {
    tree = dirname(tree);
  }
  // Some MCP hosts launch from a neutral directory outside Git.
  if (dirname(tree) === tree) {
    tree = root;
  }
  if (location(tree, project).common !== common) {
    throw new Error("Wrong worktree");
  }
  process.chdir(tree);
  if (mode === "memory") {
    startMemory(join(directory, "memory"), tree, childEnvironment);
    return;
  }
  if (mode !== "index" || !entry) {
    throw new Error("Unknown server");
  }
  // The folder adapter takes a fixed root even if the host sends other roots.
  const args = process.env.CLAUDE_PROJECT_DIR
    ? ["--agent", "claude-code"]
    : ["--agent", "vscode", "--workspace-folder", tree];
  const child = spawn(process.execPath, [entry, ...args], {
    stdio: "inherit",
    env: {
      ...childEnvironment,
      CLAUDE_PROJECT_DIR: tree,
      CONTEXT_MODE_DATA_DIR: join(directory, "index"),
    },
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => child.kill(signal));
  }
  child.once("exit", (code, signal) => {
    process.exitCode = code ?? (signal === "SIGTERM" ? 0 : 1);
  });
}

const [action, project, mode, entry] = process.argv.slice(2);
if (!action || !project?.trim() || !mode) {
  throw new Error("Use config <project-id> <path-to-server.mjs>");
}
if (action === "config") {
  process.stdout.write(
    JSON.stringify(configure(project, resolve(mode))) + "\n",
  );
} else {
  launch(action, project, mode, entry);
}
