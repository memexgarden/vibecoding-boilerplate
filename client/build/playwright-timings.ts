import path from "node:path";
import type { Reporter, Suite, FullConfig } from "@playwright/test/reporter";
import { observeTimings, repoRoot, type Timing } from "./test-timings.ts";

export default class PlaywrightTimings implements Reporter {
  private suite?: Suite;
  private config?: FullConfig;

  onBegin(config: FullConfig, suite: Suite) {
    this.suite = suite;
    this.config = config;
  }

  onEnd: NonNullable<Reporter["onEnd"]> = (result) => {
    observeTimings(() => {
      const files = new Map<string, Timing>();
      const ids: string[] = [];
      for (const test of this.suite?.allTests() ?? []) {
        if (test.outcome() === "skipped") {
          continue;
        }
        ids.push(test.id);
        const file = path
          .relative(repoRoot, test.location.file)
          .split(path.sep)
          .join("/");
        const row = files.get(file) ?? { file, group: "browser", duration: 0 };
        for (const attempt of test.results) {
          row.duration += attempt.duration;
        }
        files.set(file, row);
      }
      return {
        rows: [...files.values()],
        workers: this.config?.workers ?? 1,
        filter: ids.toSorted().join(","),
        passed: result.status === "passed",
      };
    });
  };
}
