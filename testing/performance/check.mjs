import { scenario } from "../performance.project.mjs";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import process from "node:process";
import { measure } from "./run.mjs";
import { regressions, summarize } from "./report.mjs";

const cache = resolve(".cache/render-benchmark");
const evidence = join(cache, "passed.json");
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const write = (file, value) =>
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
const log = (text) => process.stdout.write("[render-benchmark] " + text + "\n");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const git = (...args) =>
  execFileSync("git", args, { maxBuffer: 128 * 1024 * 1024 });
function inputs() {
  const paths = [
    "client",
    "common",
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "patches",
    "config",
    "testing",
    "server",
  ];
  const head = git("rev-parse", "HEAD").toString().trim();
  const digest = createHash("sha256")
    .update(head)
    .update(git("diff", "--binary", "HEAD", "--", ...paths));
  for (const file of git(
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
    "--",
    ...paths,
  )
    .toString()
    .split("\0")
    .filter(Boolean)
    .toSorted()) {
    digest.update(file).update(hash(readFileSync(file)));
  }
  return { head, key: digest.digest("hex") };
}

async function main() {
  const mode = process.argv.includes("--fresh")
    ? "local"
    : (process.env.RENDER_BENCHMARK ?? "auto");
  if (mode === "skip") {
    if (!process.env.RENDER_SKIP_REASON?.trim()) {
      throw new Error("Set RENDER_SKIP_REASON");
    }
    return log("SKIPPED: " + process.env.RENDER_SKIP_REASON);
  }
  if (!["local", "auto"].includes(mode)) {
    throw new Error("RENDER_BENCHMARK must be auto, local or skip");
  }
  const { head, key } = inputs();
  if (mode === "auto" && existsSync(evidence)) {
    const prior = read(evidence);
    if (
      prior.runner === "local" &&
      prior.key === key &&
      prior.head === head &&
      prior.passed === true
    ) {
      summarize(prior.samples);
      log(
        "Reusing " + prior.runner + " pass for " + head + " from " + evidence,
      );
      for (const flag of prior.flags) {
        log("REVIEW " + JSON.stringify(flag));
      }
      return;
    }
  }
  mkdirSync(cache, { recursive: true });
  rmSync(evidence, { force: true });

  const runId = randomUUID();
  const runner = "local";
  log("Preparing " + runner + " benchmark for " + head);
  const samples = [];
  const browser = await measure((sample) => samples.push(sample));
  if (!browser || inputs().key !== key) {
    throw new Error(
      "Missing browser version or benchmark inputs changed during run",
    );
  }
  const summary = summarize(samples);
  const corpus = hash(JSON.stringify(scenario));
  const baselineFile = join(
    cache,
    hash(JSON.stringify([runner, browser, corpus, 2])) + ".baseline.json",
  );
  const baseline = existsSync(baselineFile) ? read(baselineFile) : null;
  const flags = baseline ? regressions(summary, baseline.summary) : [];
  const report = {
    runId,
    head,
    key,
    runner,
    browser,
    corpus,
    baseline: baseline?.head ?? null,
    summary,
    flags,
    samples,
    passed: true,
  };
  if (!baseline) {
    write(baselineFile, { head, summary });
    log("First matching run established a baseline. No comparison yet.");
  }
  write(evidence, report);
  for (const [metric, { median, min, max }] of Object.entries(summary)) {
    log(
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
  log(
    "PASS " +
      flags.length +
      " review flags. Five runs per width, median [min, max]. Evidence: " +
      evidence,
  );
}
await main();
