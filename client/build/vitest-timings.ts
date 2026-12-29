import path from "node:path";
import type { Reporter } from "vitest/node";
import { observeTimings, repoRoot, type Timing } from "./test-timings.ts";

export default class VitestTimings implements Reporter {
  reportRoot = repoRoot;

  onTestRunEnd: NonNullable<Reporter["onTestRunEnd"]> = (
    modules,
    errors,
    reason,
  ) => {
    observeTimings(() => {
      const config = modules[0]?.project.vitest.config;
      const rows: Timing[] = [];
      const ids: string[] = [];
      for (const module of modules) {
        const collectionOnly = module.state() === "skipped";
        for (const test of module.children.allTests()) {
          if (test.result().state !== "skipped") {
            ids.push(test.id);
          }
        }
        const { duration, collectDuration } = module.diagnostic();
        rows.push({
          file: path
            .relative(repoRoot, module.moduleId)
            .split(path.sep)
            .join("/"),
          group: module.project.name === "unit" ? "unit" : "application",
          collectionOnly,
          duration: collectionOnly ? 0 : Math.round(duration),
          collect: Math.round(collectDuration),
        });
      }
      return {
        rows,
        workers: config?.maxWorkers ?? 1,
        filter: ids.toSorted().join(","),
        passed: reason === "passed" && !errors.length,
      };
    }, this.reportRoot);
  };
}
