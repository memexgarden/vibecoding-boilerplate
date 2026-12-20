// The model runs of `pnpm run review:local`. Each model runs as the job of
// the "Agent review" workflow does, with the settings of that workflow.

import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { root } from "./agent-review-constants.ts";

export class Refusal extends Error {}

const WORKFLOW_FILE = ".github/workflows/agent-review.yml";
const MODEL_VARIABLES = [
  "CLAUDE_MODEL",
  "CLAUDE_EFFORT",
  "CODEX_MODEL",
  "CODEX_EFFORT",
] as const;

/** Reads the `env:` block of the workflow, so that CI and this run agree. */
export function workflowSettings(): Record<
  (typeof MODEL_VARIABLES)[number],
  string
> {
  const lines = readFileSync(path.join(root, WORKFLOW_FILE), "utf8").split(
    "\n",
  );
  const start = lines.indexOf("env:");
  const values = new Map<string, string>();
  for (const line of start === -1 ? [] : lines.slice(start + 1)) {
    if (line.trim() !== "" && !line.startsWith(" ")) {
      break;
    }
    const match = line.match(/^ +([A-Z_]+): *(.+?) *$/);
    if (match?.[1] && match[2]) {
      values.set(match[1], match[2].replace(/^(["'])(.*)\1$/, "$2"));
    }
  }
  const settings = {} as Record<(typeof MODEL_VARIABLES)[number], string>;
  for (const name of MODEL_VARIABLES) {
    const value = values.get(name);
    if (!value) {
      throw new Refusal(`The env block of ${WORKFLOW_FILE} has no ${name}.`);
    }
    settings[name] = value;
  }
  return settings;
}

export function runModel({
  name,
  directory,
  environment,
}: {
  name: "claude" | "codex";
  directory: string;
  environment: NodeJS.ProcessEnv;
}): Promise<{ code: number | null; outputs: Record<string, string> }> {
  const outputFile = path.join(directory, `${name}-output.txt`);
  writeFileSync(outputFile, "");
  const child = spawn(process.execPath, ["scripts/agent-review.ts", name], {
    cwd: root,
    env: { ...environment, GITHUB_OUTPUT: outputFile },
  });
  const print = (stream: NodeJS.ReadableStream) => {
    let rest = "";
    stream.on("data", (chunk: Buffer) => {
      const lines = (rest + chunk.toString()).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        console.log(`[${name}] ${line}`);
      }
    });
    stream.on("end", () => rest && console.log(`[${name}] ${rest}`));
  };
  print(child.stdout);
  print(child.stderr);
  return new Promise((resolve) => {
    child.on("close", (code) => {
      const outputs: Record<string, string> = {};
      for (const line of readFileSync(outputFile, "utf8").split("\n")) {
        const at = line.indexOf("=");
        if (at > 0) {
          outputs[line.slice(0, at)] = line.slice(at + 1);
        }
      }
      resolve({ code, outputs });
    });
  });
}
