import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  linkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const task = {
  type: "string",
  minLength: 1,
  maxLength: 128,
  description: "Unique task key shared only with collaborating agents.",
};
const summary = {
  type: "string",
  minLength: 1,
  maxLength: 4000,
  description:
    "Objective, decisions, changed files, checks, blockers and next action. No secrets.",
};
const milestone = {
  type: "string",
  enum: [
    "investigation",
    "implementation",
    "verification",
    "shipping",
    "blocked",
  ],
};
function tool(
  name: string,
  description: string,
  properties: Record<string, object>,
) {
  return {
    name,
    description,
    inputSchema: {
      type: "object",
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  };
}
const tools = [
  tool("context_checkpoint", "Save a short task update at a milestone.", {
    task,
    milestone,
    summary,
  }),
  tool(
    "context_handoff",
    "Share a self-contained summary with the next agent on this task.",
    { task, summary },
  ),
  tool(
    "context_resume",
    "Retrieve recent task updates after compaction or a change of agent.",
    { task },
  ),
  tool("context_search", "Find older summaries within one task.", {
    task,
    query: { type: "string", minLength: 1, maxLength: 120 },
  }),
  tool(
    "context_inspect",
    "Report this worktree's branch, commit and changes. Repeated calls omit unchanged details.",
    {},
  ),
  tool(
    "context_health",
    "Check whether task evidence is stale and when to checkpoint.",
    { task },
  ),
  tool(
    "context_usage",
    "Measure this server's session activity and output omitted. Counts exclude provider billing.",
    {},
  ),
];
type Update = {
  at: string;
  tree: string;
  head: string;
  milestone: string;
  summary: string;
};
function validate(name: string, args: Record<string, unknown>) {
  const found = tools.find((item) => item.name === name);
  if (!found || !args || typeof args !== "object" || Array.isArray(args)) {
    throw new Error("Unknown tool or invalid input");
  }
  const { properties, required } = found.inputSchema;
  if (Object.keys(args).length !== required.length) {
    throw new Error("Unexpected arguments");
  }
  for (const key of required) {
    const value = args[key];
    const field = properties[key] as { maxLength?: number; enum?: string[] };
    if (
      typeof value !== "string" ||
      !value.trim() ||
      value.length > (field.maxLength ?? 128) ||
      (field.enum && !field.enum.includes(value))
    ) {
      throw new Error("Invalid " + key);
    }
  }
  return args as Record<string, string>;
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex");

export function startMemory(
  directory: string,
  tree: string,
  env: NodeJS.ProcessEnv,
) {
  const git = (...args: string[]) =>
    execFileSync("git", ["--no-optional-locks", ...args], {
      encoding: "utf8",
      env,
      maxBuffer: 16 << 20,
    }).trimEnd();

  mkdirSync(directory, { recursive: true, mode: 0o700 });
  let previous = "",
    calls = 0,
    omittedBytes = 0,
    repeats = 0;
  function call(name: string, raw: Record<string, unknown>) {
    const args = validate(name, raw);
    calls++;
    if (name === "context_usage") {
      return { calls, repeats, omittedBytes };
    }
    const head = git("rev-parse", "--revs-only", "HEAD");
    if (name === "context_inspect") {
      const branch = git("branch", "--show-current");
      const status = git("status", "--short");
      const diff = git("diff", "--no-ext-diff", "--stat", head || "--cached");
      const report = JSON.stringify({
        tree,
        head,
        branch,
        status: status.slice(0, 2000),
        diff: diff.slice(0, 2000),
        truncated: status.length > 2000 || diff.length > 2000,
      });
      const key = hash(JSON.stringify([tree, head, branch, status, diff]));
      if (previous === key) {
        repeats++;
        omittedBytes += Math.max(
          0,
          Buffer.byteLength(report) -
            Buffer.byteLength("Git summary unchanged"),
        );
        return "Git summary unchanged";
      }
      previous = key;
      return report;
    }
    const folder = join(directory, hash(args.task!));
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (name === "context_checkpoint" || name === "context_handoff") {
      const update: Update = {
        tree,
        head,
        at: new Date().toISOString(),
        milestone: args.milestone ?? "handoff",
        summary: args.summary!,
      };
      const temp = join(folder, randomUUID() + ".tmp");
      writeFileSync(temp, JSON.stringify(update), {
        flag: "wx",
        mode: 0o600,
      });
      // An exclusive link publishes the complete record and breaks ties
      // between agents writing to the same task in one millisecond.
      try {
        const timestamp = Date.parse(update.at);
        for (let sequence = 0; ; sequence++) {
          const suffix = String(sequence).padStart(8, "0");
          try {
            linkSync(temp, join(folder, timestamp + "-" + suffix + ".json"));
            break;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
              throw error;
            }
          }
        }
      } finally {
        try {
          unlinkSync(temp);
        } catch {
          process.stderr.write("Unable to clean up temporary checkpoint.\n");
        }
      }
      return { saved: update.milestone, head };
    }
    const files = readdirSync(folder)
      .filter((fileName) => fileName.endsWith(".json"))
      .toSorted()
      .toReversed();
    const read = (fileName: string): Update =>
      JSON.parse(readFileSync(join(folder, fileName), "utf8"));
    const last = files[0] ? read(files[0]) : undefined;
    if (name === "context_health") {
      return {
        head,
        updates: files.length,
        last: last?.at ?? null,
        milestone: last?.milestone ?? null,
        checkpointNeeded:
          !last ||
          last.head !== head ||
          last.tree !== tree ||
          Boolean(git("status", "--porcelain")),
      };
    }
    const updates: Update[] = [];
    for (const file of files) {
      const row = read(file);
      if (
        name === "context_resume" ||
        row.summary.toLowerCase().includes(args.query!.toLowerCase())
      ) {
        updates.unshift(row);
        if (updates.length === 3) {
          break;
        }
      }
    }
    return { tree, head, updates };
  }

  function respond(line: string) {
    const request = JSON.parse(line);
    if (
      !request ||
      typeof request !== "object" ||
      request.jsonrpc !== "2.0" ||
      typeof request.method !== "string"
    ) {
      return { id: null, error: { code: -32600, message: "Invalid Request" } };
    }
    const { id, method, params } = request;
    if (id === undefined) {
      return;
    }
    switch (method) {
      case "initialize":
        return {
          id,
          result: {
            protocolVersion: [
              "2024-11-05",
              "2025-03-26",
              "2025-06-18",
              "2025-11-25",
            ].includes(params?.protocolVersion)
              ? params.protocolVersion
              : "2025-11-25",
            capabilities: { tools: {} },
            serverInfo: { name: "smart-compaction", version: "1.0.0" },
          },
        };
      case "ping":
        return { id, result: {} };
      case "tools/list":
        return { id, result: { tools } };
      case "tools/call": {
        try {
          const answer = call(params?.name, params?.arguments ?? {});
          return {
            id,
            result: {
              content: [
                {
                  type: "text",
                  text:
                    typeof answer === "string"
                      ? answer
                      : JSON.stringify(answer),
                },
              ],
            },
          };
        } catch (error) {
          return {
            id,
            result: {
              isError: true,
              content: [
                {
                  type: "text",
                  text:
                    error instanceof Error
                      ? error.message
                      : "Context operation failed",
                },
              ],
            },
          };
        }
      }
      default:
        return { id, error: { code: -32601, message: "Method not found" } };
    }
  }
  createInterface({ input: process.stdin, crlfDelay: Infinity }).on(
    "line",
    (line) => {
      try {
        const answer = respond(line);
        if (answer) {
          process.stdout.write(
            JSON.stringify({ jsonrpc: "2.0", ...answer }) + "\n",
          );
        }
      } catch {
        process.stdout.write(
          JSON.stringify({
            jsonrpc: "2.0",
            id: null,
            error: { code: -32700, message: "Parse error" },
          }) + "\n",
        );
      }
    },
  );
}
