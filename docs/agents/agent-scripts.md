# Scripts of agent tasks

Put deterministic steps and tests in `scripts/`. Run them through
[Swamp](setup.md#swamp) in `workflows/` or use the commands directly. Keep
judgment in skills. Scripts add no test quota or local E2E requirement. Follow
[testing](testing.md) for coverage and proof.

## The workflows

| Workflow           | Command or script             | Use                                    |
| ------------------ | ----------------------------- | -------------------------------------- |
| `start-project`    | `scripts/start-project.ts`    | Template clone                         |
| `optional-feature` | `scripts/optional-feature.ts` | Project feature installation or update |
| `sync-template`    | `pnpm run template:sync`      | Project sync                           |
| `pr-ready`         | `pnpm run pr:ready`           | Local checks and CI status             |
| `pr-ship`          | `pnpm run pr:ship`            | Authorized publication                 |
| `issues-join`      | `pnpm run issues:join`        | Main checkout                          |
| `ui-screens`       | `pnpm run ui:screens`         | Visual inspection                      |
| `check-coss`       | `pnpm run check:coss`         | Component changes                      |

## Optional features

New projects have no optional features installed. `pnpm run feature:list` reads
local Git history at the commit in `template-version.json`. Follow
`optional-feature` for permissions and checks. Run
`pnpm run feature:add image-validation` for Sharp or use `pdf-validation` for
MuPDF. Each decoder works alone and includes `file-storage`, which alone accepts
UTF-8 text. `error-counts` adds a local operator command to group errors by
source and level.

The installer writes project files and source commits in
`installed-features.json`. It never runs migrations. After sync run
`pnpm run feature:update`. If edits block replacement, compare them against both
template commits.

## Component checks

After each install, `install-coss.ts` runs `pnpm run ui:style-guide` to generate
`ui-style-guide.md` from `coss.css` and generated parts.
`pnpm run check:style-guide` detects drift. `pnpm run check:coss-css` uses the
build compiler to check breakpoints and `animate-*` and `font-*` utilities
across all generated parts, including unbundled parts.

## Local checks and shipping

`pnpm run check` runs `ci:checks`, including CSS checks. Run application,
browser and live-start tests separately. Drafts skip normal CI. Complete the
local checks and finalize the source before publication. Follow [CI](ci.md) for
`pr:ship`, `pr:push` and `pr:ready evidence`. CI still gates merges, including
syncs. Keep evidence outside the source tree. New source commits invalidate it.
Never commit just to record evidence.

## E2E commands

Root `e2e.config.ts` forwards to `testing/e2e/e2e.config.ts`.

```sh
pnpm run test:e2e
pnpm run test:e2e:proof --base SHA --scenario FILE --assertion-line N
pnpm run test:e2e:mutate FILE --find '.toContainText(value)' --replace '.toContainText("wrong")'
```

Proof compares separate base and head builds. Mutation must fail at the changed
JSON literal assertion. It checks sensitivity only. Distinguish startup, setup,
device and assertion failures. Missing captures and empty required selections
cannot pass.

Keep full scheduled E2E and native runs in Railway CI. Local E2E is optional.
`test:e2e:mobile` needs a `DeviceProvider`, actual app and device. A viewport
cannot establish native proof. `test:browser` checks the build in local
`pr:ready` and in ready pull request CI.

## Other choices

Eval `verify` checks scores. Coverage is diagnostic. Agents compose features.
Lint identifies missing files. Select tests by risk. Lint does not require
copying all example tests.
