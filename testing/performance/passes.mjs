// The local passes of this checkout, newest first. Hosted runs never read or
// write them: CI measures the exact commit that it tests.
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { regressions } from "./report.mjs";

export const passesFile = resolve(".cache/render-benchmark/passes.json");
const LIMIT = 10;

function readPasses() {
  let text;
  try {
    text = readFileSync(passesFile, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
  try {
    const passes = JSON.parse(text);
    if (Array.isArray(passes)) {
      return passes;
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
  }
  process.stdout.write(
    "[render-benchmark] Ignoring the damaged " + passesFile + "\n",
  );
  return [];
}

// The rename keeps the file complete when a run stops during the write.
function writePasses(passes) {
  mkdirSync(dirname(passesFile), { recursive: true });
  const partial = passesFile + "." + process.pid + ".tmp";
  try {
    writeFileSync(partial, JSON.stringify(passes, null, 2) + "\n");
    renameSync(partial, passesFile);
  } finally {
    rmSync(partial, { force: true });
  }
}

export function forgetPass(key) {
  const passes = readPasses();
  const rest = passes.filter((pass) => pass?.key !== key);
  if (rest.length !== passes.length) {
    writePasses(rest);
  }
}

export function keepPass(pass) {
  const rest = readPasses().filter((entry) => entry?.key !== pass.key);
  writePasses([pass, ...rest].slice(0, LIMIT));
}

// Counts the flags again, so a changed or incomplete record cannot hide one.
function intact({ pass, project, baseline }) {
  const { summary, flags } = pass;
  return (
    pass.passed === true &&
    pass.runner === "local" &&
    typeof pass.runId === "string" &&
    typeof pass.head === "string" &&
    typeof summary === "object" &&
    summary !== null &&
    Object.keys(baseline.medians).every((metric) => metric in summary) &&
    Object.values(summary).every((row) =>
      [row?.median, row?.min, row?.max].every(Number.isFinite),
    ) &&
    JSON.stringify(regressions(summary, baseline, project)) ===
      JSON.stringify(flags)
  );
}

export function findPass({ key, project, baseline }) {
  const pass = readPasses().find((entry) => entry?.key === key);
  return pass && intact({ pass, project, baseline }) ? pass : undefined;
}
