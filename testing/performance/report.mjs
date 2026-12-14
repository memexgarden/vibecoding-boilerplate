import { scenario } from "../performance.project.mjs";
import { phases, repeats, widths } from "./run.mjs";

const common = [
  "drawnFrames",
  "paints",
  "commits",
  "renderFrames",
  "mounts",
  "updates",
  "unmounts",
  "rowMeasurements",
  "measuredRows",
  "rowRemounts",
  "frames",
  "longFrames",
  "worstFrameMs",
  "mountedRows",
  "layouts",
  "styleRecalculations",
];

export function summarize(samples) {
  if (samples.length !== widths.length * phases.length * repeats) {
    throw new Error("incomplete-render-run");
  }
  const summary = {};
  for (const width of widths) {
    const rows = samples.filter((row) => row.width === width);
    const index = rows[0]?.index;
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      rows.some((row) => row.index !== index)
    ) {
      throw new Error("inconsistent-card");
    }
    for (const phase of phases) {
      const group = rows.filter((row) => row.phase === phase);
      if (
        group.length !== repeats ||
        !Array.from({ length: repeats }, (_, i) => i + 1).every((i) =>
          group.some((row) => row.repeat === i),
        )
      ) {
        throw new Error("missing-or-duplicate-repeat");
      }
      const keys = [...common];
      if (phase === "open") {
        keys.push("openMs", "renderMs");
      } else if (phase !== "return") {
        keys.push("elapsedMs");
      }
      for (const metric of keys) {
        const values = group
          .map((row) => row.metrics[metric])
          .toSorted((a, b) => a - b);
        if (
          values.some((value) => !Number.isFinite(value) || value < 0) ||
          ((metric === "frames" ||
            metric === "mountedRows" ||
            metric === "elapsedMs" ||
            (phase === "open" &&
              [
                "drawnFrames",
                "paints",
                "openMs",
                "renderMs",
                "commits",
                "mounts",
                "renderFrames",
              ].includes(metric))) &&
            values[0] === 0)
        ) {
          throw new Error(
            "invalid-render-metric " + width + " " + phase + " " + metric,
          );
        }
        summary[width + "/" + phase + "/" + metric] = {
          median: values[Math.floor(repeats / 2)],
          min: values[0],
          max: values.at(-1),
        };
      }
    }
  }
  return summary;
}

export function regressions(summary, baseline) {
  const flags = [];
  for (const [key, { median }] of Object.entries(summary)) {
    // More animation callbacks within the same interval can mean smoother
    // scrolling. Compare frames with actual React work separately.
    if (key.endsWith("/mountedRows") || key.endsWith("/frames")) {
      continue;
    }
    const prior = baseline[key]?.median;
    if (!Number.isFinite(prior)) {
      throw new Error("invalid-render-baseline " + key);
    }
    if (median > prior * (1 + scenario.threshold)) {
      flags.push({
        key,
        prior,
        median,
        percent: prior === 0 ? null : Math.round((median / prior - 1) * 100),
      });
    }
  }
  return flags;
}
