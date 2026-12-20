# Rendering benchmark

A project opts in with `testing/performance.project.mjs`. Without that file the
project has no performance checks and needs no setting or skip reason. The
template benchmarks its component gallery from `testing/performance.template.mjs`.
That file and its baseline are template-only, so no project receives them.

`testing/performance/` is the runner. Do not change it in a project. It starts
the app, opens five fresh browser contexts per width (1280 and 390 px), blocks
other origins, counts React and browser work in each phase (open, expand,
collapse, scroll, return), checks the samples and compares medians with the
baseline. The default export of the registration gives:

- `dataset` and `journeyVersion`. Change them when the data or the journey
  changes.
- `automatic.local` and `automatic.hosted`. Each turns on one automatic check.
- `paths.include` and `paths.exclude`: the rendering inputs as Git pathspecs.
  Include UI, styles, frontend logic, shared components, rendering dependencies,
  build configuration and benchmark data. Leave out backend-only code,
  migrations, documents and unrelated tests and tools. The registration, its
  baseline and the runner are always inputs.
- `metrics`: the work counts to compare, and `threshold` (0.2 for 20%).
- `probe.rows` and `probe.rowKey`: the list rows and the attribute that
  identifies a row.
- `chromium()`: the Playwright Chromium of the project.
- `start()`: builds and starts the app, and returns `{ origin, stop }`.
- `journey({ page, origin, width, phase, afterPaint })`: runs each phase in
  `phase(name, interact)`, checks the layout and returns `{ target }`, the
  element that each run acts on. `interact` can return `{ timings }`.

Import heavy modules inside the functions. The hosted plan step loads the
registration without installed dependencies.

## Commands

- `pnpm run ci:local:project` is the automatic local check. `pr:ready`,
  `pr:ship` and `pr:push` run it last. It runs only when `automatic.local` is
  on and a rendering input changed since the merge base with the default
  branch. It reuses `.cache/render-benchmark/passed.json` while the inputs are
  the same, also across commits that change no input.
- The `Rendering benchmark` job of `ci.yml` is the automatic hosted check. It
  uses the same selection against the base branch of the pull request.
- `pnpm run benchmark` runs and compares now.
- `pnpm run benchmark:update` runs and writes the baseline.

Install Chromium with `pnpm run test:browser:install` first.

## Baseline

The registration's baseline (`testing/performance.project.baseline.json`) is a
committed file. It records the medians of the compared counts and the
compatibility values: dataset, journey version, browser version, widths,
repeats, phases and metrics. No normal run and no merge writes it. Update it
only for a reviewed performance change, a new dataset or journey, or a browser
update that makes it incompatible. Commit the update with the reason.

A missing or incompatible baseline, an invalid or incomplete run and a layout
error fail the check. Compare only counts that repeat on one machine, such as
React commits, mounts, updates and unmounts, row measurements and remounts,
layouts and style recalculations. Timings, paints and frames are diagnostics
in the evidence. Before a project turns on hosted runs, check that the hosted
runner gives the same counts as the machine that wrote the baseline.

A median above the threshold, or new work where the baseline has zero, prints
a `REVIEW` line. The flag does not fail the check and needs no approval. An
agent reports each `REVIEW` line to the person in the conversation. Only on
operator request, set `RENDER_BENCHMARK=skip` and `RENDER_SKIP_REASON` for one
automatic command. A skip records no pass.

The gallery build enables `/components` with `BUILD_COMPONENT_GALLERY=1`.
Never deploy this setting.
