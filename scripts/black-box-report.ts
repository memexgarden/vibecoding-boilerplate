// Writes the report of a full black box run on `main`: a GitHub step summary, a
// JSON snapshot for the next run to compare against, and an optional short
// message to a Slack incoming webhook for scheduled runs only.
//
//   node scripts/black-box-report.ts
//
// Run it from the root of a full checkout, because coverage reads
// `client/src/features/` and the scenario files. Inputs come from the
// environment:
//   BLACK_BOX_OUTCOME       the result of the suite job (required)
//   BLACK_BOX_RUN_URL       the link to the workflow run (required)
//   BLACK_BOX_REPORT_PATH   the `summary.md` of the run; `report.json`
//                           beside it gives the counts
//   BLACK_BOX_WEBHOOK_URL   a Slack incoming webhook; without it no message
//   BLACK_BOX_SCENARIO      set when the run tested one scenario only
//   BLACK_BOX_SHA or GITHUB_SHA, GITHUB_REPOSITORY, GITHUB_STEP_SUMMARY
// The earlier snapshot is read from `.black-box-report/previous.json` and
// the new one goes to `.black-box-report/current.json`.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  formatGithubSummary,
  formatSlackMessage,
} from "./black-box-report-format.ts";
import {
  type BlackBoxSnapshot,
  computeCoverageDelta,
  readCoverageSnapshot,
  readPreviousSnapshot,
  readTestSnapshot,
  SNAPSHOT_VERSION,
} from "./black-box-report-snapshot.ts";

const REPORT_DIR = ".black-box-report";
const WEBHOOK_TIMEOUT_MS = 15_000;

function env(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

function readOptionalText(file: string | null): string | null {
  if (!file || !existsSync(file)) {
    return null;
  }
  const text = readFileSync(file, "utf8").trim();
  return text ? text : null;
}

/**
 * Sends the message and returns a line that is safe to print. The URL of
 * an incoming webhook is its credential, so no line here holds it, and
 * neither does the error text of `fetch`, which can hold the URL.
 */
async function sendSlackMessage({
  webhookUrl,
  message,
}: {
  webhookUrl: string;
  message: { text: string };
}): Promise<{ ok: boolean; line: string }> {
  let url: URL;
  try {
    url = new URL(webhookUrl);
  } catch {
    return { ok: false, line: "BLACK_BOX_WEBHOOK_URL is not a valid URL." };
  }
  if (url.protocol !== "https:") {
    return { ok: false, line: "BLACK_BOX_WEBHOOK_URL must use https." };
  }
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(message),
      redirect: "error",
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    return response.ok
      ? { ok: true, line: "Sent the Slack message." }
      : {
          ok: false,
          line: `Slack did not accept the message (HTTP ${response.status}).`,
        };
  } catch (error) {
    const timedOut =
      error instanceof Error && error.name === "TimeoutError"
        ? " The request timed out."
        : "";
    return {
      ok: false,
      line: `The Slack message could not be sent.${timedOut}`,
    };
  }
}

async function main(): Promise<void> {
  const outcome = env("BLACK_BOX_OUTCOME");
  const runUrl = env("BLACK_BOX_RUN_URL");
  if (!outcome || !runUrl) {
    throw new Error("Set BLACK_BOX_OUTCOME and BLACK_BOX_RUN_URL.");
  }
  const root = process.cwd();
  const reportPath = env("BLACK_BOX_REPORT_PATH");
  const resolvedReport = reportPath ? path.resolve(root, reportPath) : null;
  const reportDir = path.join(root, REPORT_DIR);

  const { tests, note: testsNote } = readTestSnapshot(resolvedReport);
  const { coverage, errors: coverageErrors } = readCoverageSnapshot(root);
  const snapshot: BlackBoxSnapshot = {
    version: SNAPSHOT_VERSION,
    generatedAt: new Date().toISOString(),
    repository: env("GITHUB_REPOSITORY"),
    sha: env("BLACK_BOX_SHA") ?? env("GITHUB_SHA"),
    outcome,
    runUrl,
    scenario: env("BLACK_BOX_SCENARIO"),
    tests,
    testsNote,
    coverage,
    coverageErrors,
  };
  const { previous, note: previousNote } = readPreviousSnapshot(
    path.join(reportDir, "previous.json"),
  );
  const delta = computeCoverageDelta({ previous, current: snapshot });

  mkdirSync(reportDir, { recursive: true });
  writeFileSync(
    path.join(reportDir, "current.json"),
    `${JSON.stringify(snapshot, null, 2)}\n`,
  );

  const summary = formatGithubSummary({
    snapshot,
    delta,
    previousNote,
    reportMarkdown: readOptionalText(resolvedReport),
  });
  const summaryFile = env("GITHUB_STEP_SUMMARY");
  if (summaryFile) {
    appendFileSync(summaryFile, summary);
    console.log("Wrote the black box report to the step summary.");
  } else {
    console.log(summary);
  }

  const webhookUrl = env("BLACK_BOX_WEBHOOK_URL");
  if (!webhookUrl) {
    console.log("BLACK_BOX_WEBHOOK_URL is not set, so no Slack message.");
    return;
  }
  const result = await sendSlackMessage({
    webhookUrl,
    message: formatSlackMessage({ snapshot, delta }),
  });
  if (result.ok) {
    console.log(result.line);
    return;
  }
  // The report files are already written, so only the message is lost. A
  // failed step makes the lost message visible in the run.
  console.log(`::error title=Black box report::${result.line}`);
  process.exitCode = 1;
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  await main();
}
