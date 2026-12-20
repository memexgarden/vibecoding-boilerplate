---
name: start-project
description: Start a new project from the template repository, keeping its Git history so that the project can take later template changes. Use when asked to create a new project, app, or repository from this boilerplate, or to set up a fresh clone of the template as a project.
---

# Start a project

Read `docs/agents/template.md`. Ask for the project name (lowercase letters,
digits and hyphens), display name, existing empty repository URL, account
mode (`single-owner` for one owner, or `open-sign-up` so each visitor can
make an account) and whether to run Renovate separately.
Default to template dependency updates. Never create the remote, fork or use
GitHub's template button. `scripts/start-project.ts` makes every change. Do
not make its changes by hand or edit the clone before it runs.

```sh
git clone <template URL> <project name>
cd <project name>
swamp workflow run start-project \
  --input projectName=<project name> \
  --input productName="<product name>" \
  --input originUrl=<project URL> \
  --input accountMode=<account mode>
```

For independent Renovate add `--input renovate=keep`. Without Swamp add
`--renovate keep` to `prepare` for the same choice and use
these commands in order.

```sh
pnpm install --frozen-lockfile
pnpm exec node scripts/start-project.ts prepare \
  --project-name <project name> --product-name "<product name>" \
  --origin-url <project URL> --account-mode <account mode>
pnpm run check
pnpm exec node scripts/start-project.ts finish
```

`prepare` validates before writing. Correct invalid inputs and retry.
A missing edit target is a template defect. Fix `scripts/start-project.ts`
in the template repository. After preparation,
fix failures and resume at the failed step.

Expect remotes `template` and `origin`, package and database names,
`APP_NAME`, account settings including browser tests, a new README,
`template-version.json` with the starting commit and a unique Swamp ID.
The script removes `templateOnly` files from `scripts/template-paths.json`,
including this skill. `finish` commits once and removes the script and its
workflow. Keep notes until a
replacement exists, then use `remove-example`.

After initialization, run `node scripts/instructions.mjs` in the new
project and follow the listed guides. Save project-specific instructions
through modify-project. Use its deployment scope for installation details
and its publishing scope for any CI reporting. Keep shared rules intact.

Tell the person to create `.env` per `setup.md`, push with the printed command,
set the maintainers and label of the "Template-owned files" check per
`sync.md` and enable beads
after pushing per `beads.md`. Push only on request. Do not run browser
suites locally for setup or claim remote proof. CI supplies browser, E2E and
live evidence after authorized publication.
