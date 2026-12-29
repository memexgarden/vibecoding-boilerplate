// Modes:
// - no flag: the automatic local check (`ci:local:project`). Only this mode
//   reuses a pass.
// - --plan-hosted: tells the hosted job whether to install and run.
// - --hosted: the automatic hosted check.
// - --fresh: a manual run (`benchmark`).
// - --update: a manual run that writes the baseline (`benchmark:update`).
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { execFileSync } from "node:child_process";
import { measurementKey } from "./inputs.mjs";
import { findPass, forgetPass, keepPass, passesFile } from "./passes.mjs";
import {
  baseRef,
  changedInputs,
  inputKey,
  loadProject,
  registrations,
} from "./project.mjs";
import {
  compared,
  compatibility,
  incompatible,
  regressions,
  summarize,
} from "./report.mjs";
import { browserVersion, measure } from "./run.mjs";

const cache = resolve(".cache/render-benchmark");
const evidence = join(cache, "passed.json");
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const write = (file, value) =>
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
const log = (text) => process.stdout.write("[render-benchmark] " + text + "\n");
const headCommit = () =>
  execFileSync("git", ["rev-parse", "HEAD"]).toString().trim();
const flagsOf = (args) =>
  ["--plan-hosted", "--hosted", "--fresh", "--update"].filter((flag) =>
    args.includes(flag),
  );

function output(run) {
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, "run=" + run + "\n");
  }
}

function print({ summary, flags, project }) {
  const counted = compared(summary, project);
  for (const [metric, { median, min, max }] of Object.entries(summary)) {
    log(
      (metric in counted ? "" : "diagnostic ") +
        metric +
        " " +
        median.toFixed(1) +
        " [" +
        min.toFixed(1) +
        ", " +
        max.toFixed(1) +
        "]",
    );
  }
  for (const flag of flags) {
    log("REVIEW " + JSON.stringify(flag));
  }
}

// Returns false when an automatic mode has nothing to check.
function selected({ project, hosted }) {
  if (!project) {
    log("No " + registrations[0] + ". This project has no performance checks.");
    return false;
  }
  if (!project.automatic[hosted ? "hosted" : "local"]) {
    log(
      "Automatic " +
        (hosted ? "hosted" : "local") +
        " runs are off in " +
        project.files.registration +
        ".",
    );
    return false;
  }
  if (process.env.RENDER_BENCHMARK === "skip") {
    if (!process.env.RENDER_SKIP_REASON?.trim()) {
      throw new Error("Set RENDER_SKIP_REASON");
    }
    log("SKIPPED: " + process.env.RENDER_SKIP_REASON + ". No pass recorded.");
    return false;
  }
  const base = baseRef();
  const changed = changedInputs(project, base);
  if (!changed.length) {
    log("No rendering input changed since " + base + ".");
    return false;
  }
  log(
    changed.length +
      " rendering inputs changed since " +
      base +
      ": " +
      changed.slice(0, 5).join(", ") +
      (changed.length > 5 ? ", ..." : ""),
  );
  return true;
}

function readBaseline({ project }) {
  const baselineFile = project.files.baseline;
  if (!existsSync(baselineFile)) {
    throw new Error(
      "Missing " +
        baselineFile +
        ". Run `pnpm run benchmark:update`, review the counts and commit the file.",
    );
  }
  const baseline = read(baselineFile);
  const fields = incompatible(baseline, compatibility(project, null)).filter(
    (field) => field !== "browser",
  );
  if (fields.length) {
    throw new Error(
      baselineFile +
        " has another " +
        fields.join(", ") +
        ". Run `pnpm run benchmark:update` after review and commit the file.",
    );
  }
  return baseline;
}

// Prints a pass of the same inputs in place of a run, with its review flags.
async function reused({ project, baseline, key }) {
  const pass = findPass({ key, project, baseline });
  if (!pass) {
    return false;
  }
  let browser;
  try {
    browser = await browserVersion(project);
  } catch (error) {
    forgetPass(key);
    throw error;
  }
  const fields = incompatible(pass, compatibility(project, browser));
  if (fields.length) {
    log("The earlier pass has another " + fields.join(", ") + ".");
    return false;
  }
  print({ summary: pass.summary, flags: pass.flags, project });
  log(
    "PASS " +
      pass.flags.length +
      " review flags. Reusing run " +
      pass.runId +
      ", measured at " +
      pass.head +
      ". " +
      headCommit() +
      " has the same inputs. Evidence: " +
      passesFile,
  );
  return true;
}

async function main() {
  const args = process.argv.slice(2);
  const modes = flagsOf(args);
  if (modes.length > 1 || args.length !== modes.length) {
    throw new Error(
      "Use at most one of --plan-hosted, --hosted, --fresh, --update",
    );
  }
  const mode = modes[0] ?? "--local";
  const project = await loadProject();
  if (mode === "--fresh" || mode === "--update") {
    if (!project) {
      throw new Error("No " + registrations[0] + ". Register a journey first.");
    }
  } else {
    const run = selected({ project, hosted: mode !== "--local" });
    output(run);
    if (!run || mode === "--plan-hosted") {
      return;
    }
  }
  const baseline = mode === "--update" ? null : readBaseline({ project });
  const key = inputKey(project);
  const inputs = mode === "--hosted" ? null : measurementKey(project);
  if (inputs?.unknown.length) {
    log(
      "This run cannot use or give a reusable pass. No hash for: " +
        inputs.unknown.join(", "),
    );
  }
  if (inputs?.key) {
    if (
      mode === "--local" &&
      (await reused({ project, baseline, key: inputs.key }))
    ) {
      return;
    }
    // A run that fails or stops must not leave an earlier pass behind.
    forgetPass(inputs.key);
  }
  mkdirSync(cache, { recursive: true });
  rmSync(evidence, { force: true });

  const runId = randomUUID();
  const head = headCommit();
  log("Measuring " + head + " (run " + runId + ")");
  const samples = [];
  const browser = await measure(project, (sample) => samples.push(sample));
  if (!browser || inputKey(project) !== key) {
    throw new Error(
      "Missing browser version or benchmark inputs changed during run",
    );
  }
  const steady = inputs?.key && measurementKey(project).key === inputs.key;
  const summary = summarize(samples);
  const current = compatibility(project, browser);
  const baselineFile = project.files.baseline;
  let flags = [];
  if (baseline) {
    const fields = incompatible(baseline, current);
    if (fields.length) {
      throw new Error(
        baselineFile +
          " has another " +
          fields.join(", ") +
          ". Run `pnpm run benchmark:update` after review and commit the file.",
      );
    }
    flags = regressions(summary, baseline, project);
  } else {
    write(baselineFile, {
      compatibility: current,
      recorded: { head, platform: process.platform + "-" + process.arch },
      medians: compared(summary, project),
    });
    log("Wrote " + baselineFile + ". Review the counts and commit the file.");
  }
  write(evidence, {
    runId,
    head,
    key: inputKey(project),
    runner: mode === "--hosted" ? "hosted" : "local",
    compatibility: current,
    summary,
    flags,
    samples,
    passed: true,
  });
  if (steady) {
    keepPass({
      // An update wrote the baseline, which is an input.
      key: baseline ? inputs.key : measurementKey(project).key,
      runId,
      head,
      runner: "local",
      compatibility: current,
      summary,
      flags,
      passed: true,
    });
  } else if (inputs?.key) {
    log("Other files changed during the run, so no later run reuses it.");
  }
  print({ summary, flags, project });
  log(
    "PASS " +
      flags.length +
      " review flags. Five runs per width, median [min, max]. Evidence: " +
      evidence,
  );
}
await main();
