# Agent documentation

Before each task, read the guides for the changes below.
[AGENTS.md](../../AGENTS.md) applies to every change.

## Documents

### Development

- [Setup and commands](setup.md) covers installation, configuration and checks.
- [Code architecture](code-architecture.md) applies to all workspace code. Read
  [Effect](effect.md) for async changes and [Database](database.md) for schema,
  migrations or transactions.
- [Testing](testing.md) covers test selection, fixtures and regression proof.
- [Hosting](hosting.md) covers new hosts and multiple instances.
- [Route classes](recipes/route-classes.md) covers public and token access.
- [Confirm releases](recipes/confirm-releases.md) covers the approval of a
  release that was started by hand. It is off by default.
- [Error tracking](error-tracking.md) covers capture, private history and
  retries.
- [Evals](evals.md) covers prompt measurement with live models.
- [Decisions](decisions.md) explains framework, authentication and transport
  choices. Read it before changing these or test setup. See also
  [tests](decisions/testing.md), [tooling](decisions/tooling.md) and
  [TypeScript](decisions/typescript.md).

### Client

- Start with [UI components](ui-components.md) and
  [UI design](../../.agents/core/development/ui-design.md). Check coss parts, coss
  particles, Base UI shadcn components, blocks and charts, then template core,
  project and local parts in that order. Check the generated
  [style guide](ui-style-guide.md) before adding markup outside coss.
- Read [UI Logic](ui-logic.md) for React ownership and subscriptions,
  [derived values](ui-derived-values.md) for calculations across sources and
  [server data](ui-server-data.md) for shared loading and writes.
- Follow [optimistic UI](optimistic-ui.md) and use [keyed saves](keyed-saves.md)
  for per-item actions.
- Read [UI screens](ui-screens.md) before adding routes or reviewing UI. For
  each UI change, give a fresh
  [review agent](../../.agents/core/review/ui-review.md) only the person's
  request, base ref and routes. The agent reports findings without edits.
  [Fast mode](../../.agents/core/development/fast-mode.md) postpones this
  review until hardening.

### Repository operations

- Read [Beads](beads.md) before issue setup or any change with a deployment
  step.
- Read [agent scripts](agent-scripts.md) before adding or changing scripts for
  fixed steps. See [project hooks](project-hooks.md) for project-specific
  guards.
- Read [CI](ci.md) for workflows and [agent review](agent-review.md) before
  enabling review or changing its rules, workflows or secrets.
- Read `docs/agents/template.md` in the template for project creation, adoption
  and dependency updates. [Sync](sync.md) covers protected files and updates.
  Only projects have `template-version.json`, which records the source and last
  template commit for `sync-template`.

## A project's own documents

Sync preserves `docs/agents/project/` except for the obsolete
`template-changes.json` removed by `finish`. Create these files as needed.

- `rules.md` preserves older rules, the project document index and skill
  notes under matching skill headings.
- `reversals.md` records [approved exceptions](#reverse-a-decision). Both agents
  load it and `rules.md` through `AGENTS.md`.
- `review-exceptions.md` lists places in the code that break a review rule on
  purpose. See [review exceptions](agent-review.md#approved-exceptions-in-the-code).
- Read `decisions.md` and `setup.md` alongside the corresponding template
  guides.

## Where to start reading the code

| To understand                                          | Start at                                                                                           |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| How the backend is assembled                           | `server/src/features/core/compose-app.ts`, `…/core/types.ts`                                       |
| Live and test backend setup                            | `server/src/features/core/live/`, `…/core/tests/`                                                  |
| Backend routes and startup                             | `server/src/features/core/server/`                                                                 |
| Errors and request validation                          | `server/src/features/core/errors/`, `…/core/handlers/`                                             |
| How the frontend is assembled                          | `client/src/main.tsx`, `client/src/features/core/`                                                 |
| Stock coss parts and the theme                         | `client/src/features/core/ui/coss/`, `…/core/ui/theme.css`, `…/component-library/`                 |
| Pages and routing                                      | `client/src/features/core/ui/routes.tsx`                                                           |
| Calling the backend                                    | `client/src/features/api/client/`                                                                  |
| Logic and events                                       | `common/src/features/core/`                                                                        |
| Logging and Core Services                              | `common/src/features/core/services/`, `client/src/features/core/services/`                         |
| Request log and request IDs                            | `server/src/features/core/handlers/`, `…/core/server/`                                             |
| A complete backend feature                             | `server/src/features/health/`                                                                      |
| The architecture lint rules and their options          | `lint/`, `.oxlintrc.json`, `lint.project.json`                                                     |
| How a project takes template changes                   | `scripts/sync-template.ts`, `workflows/`                                                           |
| What stops an edit of a file from the template         | `.agents/hooks/guard-template-owned-files.ts`, `scripts/check-template-owned-files.ts`             |
| What runs a project's own agent hooks                  | `.agents/hooks/run-project-hooks.ts`, `docs/agents/project-hooks.md`                               |
| What installs the Git hooks again                      | `.agents/hooks/install-git-hooks.ts`                                                               |
| What tells an agent that a command was slow            | `.agents/hooks/warn-slow-commands.ts`                                                              |
| What keeps pushes to a ready pull request signed off   | `scripts/check-ready-push.ts`, `.agents/hooks/guard-pr-commands.ts`                                |
| The test fixture                                       | `client/src/features/core/tests/full-application.ts`                                               |
| The build checks in a real browser                     | `client/src/features/core/tests/browser/built-app.spec.ts`                                         |
| The E2E black box fixtures, page objects, and manifest | `testing/e2e/fixtures.ts`, `testing/e2e/page-objects/`, `testing/e2e/black-box-coverage.json`      |
| The Playwright fixture of the build checks and screens | `client/src/features/core/tests/browser/browser-test.ts`, `client/src/features/<feature>/screens/` |
| The eval harness and the model service                 | `server/src/features/core/evals/`, `…/core/scripts/eval-command.ts`, `…/ai/services/`              |

### The model feature

Use `notes` as the example for tables, routes, pages and tests. Its frontend
README maps the files to their roles. After `remove-example`, find its
replacement in `docs/agents/project/rules.md`.

## Where to add information

Record only facts that code and tests cannot explain. Update the relevant guide
and any conflicting documents together. Put general rules in
[architecture](code-architecture.md), schema and transaction rules in
[database](database.md), test rules in [testing](testing.md), choices and
reasons in [decisions](decisions.md) and configuration in [setup](setup.md). Put
unfinished work in beads. Send shared changes to the template first and sync
them into projects.

Use existing documents. Apart from the standard project files above, add
documents only on request. Update this index or the project's `rules.md` in the
same change.

### Reverse a decision

First ask whether the template should change. For a project-only exception, get
a person's approval for each change to `docs/agents/project/reversals.md`. Use
one list item per decision. Name the source file and heading, replacement,
reason and approver.

Use [instruction layers](../../.agents/core/AGENTS.md#instruction-layers) for
standing rules. Keep the existing project document index and reversals.
A `CLAUDE.md`
can contain just `@AGENTS.md` when direct access fails. Other content prevents
automatic loading. Follow the
[skill and script rules](../../.agents/core/AGENTS.md#project-documentation) for repeatable
tasks.
