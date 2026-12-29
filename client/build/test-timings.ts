import process from "node:process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const limits = { unit: 1000, application: 15000, browser: 30000 };
export type Timing = {
  file: string;
  group: keyof typeof limits;
  duration: number;
  collect?: number;
  collectionOnly?: boolean;
};

export function flags(row: Timing, previous?: number) {
  const messages: string[] = [];
  if (row.duration > limits[row.group]) {
    messages.push(`${row.group} > ${limits[row.group]}ms`);
  }
  if (row.collect !== undefined && row.collect > 500) {
    messages.push(`collection ${row.collect}ms > 500ms`);
  }
  if (previous && row.duration > previous * 1.2) {
    messages.push(
      `${previous}ms → ${row.duration}ms (+${Math.round((row.duration / previous - 1) * 100)}%)`,
    );
  }
  return messages;
}

function readBaseline(file: string): Record<string, number> {
  if (!existsSync(file)) {
    return {};
  }
  try {
    const rows: Timing[] = JSON.parse(readFileSync(file, "utf8"));
    return Object.fromEntries(
      rows
        .filter(
          (row) =>
            !row.collectionOnly &&
            typeof row.file === "string" &&
            Number.isFinite(row.duration),
        )
        .map((row) => [row.file, row.duration]),
    );
  } catch {
    process.stderr.write(
      "Test timing baseline unreadable. Reporting absolute timings only.\n",
    );
    return {};
  }
}

export const repoRoot = path.resolve(import.meta.dirname, "../..");
export function observeTimings(
  read: () => {
    rows: Timing[];
    workers: number;
    filter: string;
    passed: boolean;
    reference?: Record<string, number>;
  },
  root = repoRoot,
) {
  try {
    const { rows, workers, filter, passed, reference } = read();
    if (!rows.length) {
      return;
    }
    const dir = path.join(root, ".cache/test-timings");
    const key = createHash("sha256")
      .update(
        JSON.stringify([
          process.platform,
          process.version,
          Boolean(process.env.CI),
          workers,
          filter,
          rows.map((r) => [r.file, r.group]).toSorted(),
        ]),
      )
      .digest("hex")
      .slice(0, 16);
    const last = path.join(dir, "baseline-" + key + ".json");
    const previous = reference ?? readBaseline(last);
    const results = rows.map((row) => ({
      ...row,
      flags: flags(row, previous[row.file]),
    }));
    const warnings = results
      .filter((row) => row.flags.length)
      .toSorted(
        (a, b) => b.duration + (b.collect ?? 0) - a.duration - (a.collect ?? 0),
      );
    const summary = [
      `Test timing (advisory) — ${warnings.length}/${rows.length} flagged`,
      ...warnings
        .slice(0, 10)
        .map(
          (row) =>
            `${row.file} — ${row.collectionOnly ? "collection only" : row.duration + "ms"}, ${row.flags.join(", ")}`,
        ),
    ].join("\n");
    process.stdout.write(summary + "\n");
    if (process.env.GITHUB_STEP_SUMMARY) {
      try {
        appendFileSync(
          process.env.GITHUB_STEP_SUMMARY,
          "\n\n```text\n" + summary + "\n```\n",
        );
      } catch {
        process.stderr.write("Could not write the test timing job summary.\n");
      }
    }
    mkdirSync(dir, { recursive: true });
    const data = JSON.stringify(results, null, 2) + "\n";
    const file = path.join(dir, `${Date.now()}-${process.pid}.json`);
    writeFileSync(file, data);
    if (passed && !reference) {
      writeFileSync(last, data);
    }
    process.stdout.write(
      `Test timings saved in ${path.relative(root, file)}\n`,
    );
  } catch {
    process.stderr.write("Test timing report unavailable.\n");
  }
}
