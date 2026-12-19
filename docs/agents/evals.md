# Evals

Compare models or prompt changes by running real Logic on cases with
human-checked keys. API runs cost money. Scores measure answer quality. CI does
not run evals.

## The parts

Under `server/src/features/`, `ai/services/` defines `AIServiceInterface<Role>`.
Projects define roles and deployments select a model per role.
`AnthropicAIService` uses Messages. `FakeAIService` answers by purpose. Pass the
caller's signal to `ai.generate(request, { signal })` for cancellation and
timeouts. Signals stay outside recordings and replay keys. Disconnects may still
incur charges.

`core/evals/` contains `EvalDefinition` in `types.ts`, the composition root in
`index.ts`, `RecordingAIService` and `ReplayAIService`.
`core/scripts/eval-command.ts` supplies `runEvalCommand`.

## Add an eval

1. Construct Logic only in `core/evals/index.ts`. Inject the run's AI Service
   and in-memory Storage for one case.
2. In `<feature>/scripts/<name>-eval.ts` pass an `EvalDefinition` to
   `runEvalCommand`. Match production `defaultModels` and `provider`. Implement
   the following functions.
   - `loadCases` reads cases and keys. `check` validates them.
   - `run` calls the root factory and returns the result to save. `answers`
     supplies each purpose's correct output in oracle mode and empty output in
     null mode.
   - `score` compares one answer with its key. `results.row` formats a group.
     `verify` requires `results.share` to return the fraction correct from 0
     to 1.
   - `estimate` uses `priceOf` to predict cost.
3. Add the server entry to `knip.jsonc`. Add this script to
   `server/package.json`:

   ```json
   {
     "eval:<name>": "pnpm --filter server... run build && node dist/features/<feature>/scripts/<name>-eval.js"
   }
   ```

   Add a root script with the same name that runs
   `pnpm --filter server run eval:<name>`.

4. Run `pnpm run eval:<name> verify` after every eval or key change.

### An example

For a project-defined `title` eval, read `TITLE_EVAL_DATA` in
`core/live/config.ts`. Return `env.TITLE_EVAL_DATA?.trim() || null`. Each eval
defines its own case and key format. Here a case contains a note body and
`key.title`. `TitleLogic` requests purpose `noteTitle` with role `title`. Use
the same Logic in all modes.

In `core/evals/index.ts`, construct the Logic.

```ts
export function createTitleEval({ ai }: { ai: AIServiceInterface<"title"> }) {
  const storage = titleEvalStorage();
  return new TitleLogic({
    storage,
    services: { ai },
    transaction: (run) => run(storage),
  });
}
```

In `server/src/features/<feature>/scripts/title-eval.ts`, supply a case loader
and the prompt version. This example assumes exact title matches.

```ts
import { createTitleEval } from "../../core/evals/index.js";
import { priceOf } from "../../core/evals/model-prices.js";
import { readTitleEvalDataDir } from "../../core/live/config.js";
import { runEvalCommand } from "../../core/scripts/eval-command.js";
import { TITLE_PROMPT_VERSION } from "../utils/title-prompt.js";

interface TitleCase {
  id: string;
  body: string;
  key: { title: string };
}

await runEvalCommand<
  "title",
  TitleCase,
  { title: string },
  { right: boolean; cost: number }
>({
  name: "title",
  dataDir: readTitleEvalDataDir() ?? "",
  privateData: true,
  promptVersions: { title: TITLE_PROMPT_VERSION },
  roles: ["title"],
  defaultModels: { title: "claude-haiku-5-5" },
  loadCases: (selection) => readCases(selection),
  check: (evalCase) =>
    evalCase.key.title ? [] : [`${evalCase.id}: the key has no title`],
  estimate: ({ cases, models }) => {
    const price = priceOf(models.title) ?? { input: 0, output: 0 };
    return (cases.length * (2_000 * price.input + 200 * price.output)) / 1e6;
  },
  run: async ({ evalCase, ai }) => ({
    title: await createTitleEval({ ai }).suggestTitle({ body: evalCase.body }),
  }),
  answers: ({ evalCase, mode }) => ({
    noteTitle: () => ({ title: mode === "oracle" ? evalCase.key.title : "" }),
  }),
  score: ({ evalCase, answer }) => ({
    right: answer.result.title === evalCase.key.title,
    cost: answer.cost,
  }),
  results: {
    head: ["| Prompts | Model | Right |", "| --- | --- | --- |"],
    row: ({ prompts, model, scores }) =>
      `| ${prompts} | ${model} | ${scores.filter((s) => s.right).length} of ${scores.length} |`,
    share: (score) => (score.right ? 1 : 0),
  },
});
```

```sh
export TITLE_EVAL_DATA="<path of the data folder>"
pnpm run eval:title check
pnpm run eval:title verify
pnpm run eval:title run --runs 3 --max-cost 0.5
pnpm run eval:title score
```

## Commands

- `check` lists input errors that block `run`.
- `verify` checks inputs, deletes oracle and null answers and reruns both free
  of charge. Every case must score 100% and 0% respectively. It prints counts
  and names exceptions. It accepts `--cases` and eval flags.
- `score` rebuilds results from saved answers for free.
- `run` fills missing answers. Unknown flags fail. Declare custom `flags` and
  use `variant` to separate their answers.

| Run option                  | Effect                                              |
| --------------------------- | --------------------------------------------------- |
| `--mode`                    | Select `api` (default), `oracle` or `null`.         |
| `--max-cost`                | Set a dollar limit, required for API runs.          |
| `--dry`                     | Preview runs and cost without sending requests.     |
| `--runs`                    | Repeat each case to measure variation.              |
| `--cases`                   | Select comma-separated IDs or sets (default `all`). |
| `--model`, `--<role>-model` | Override the first or named role.                   |
| `--concurrency`             | Run this many cases together (default 2).           |
| `--key-stdin`               | Read the API key from stdin.                        |
| `--replay-from`             | Supply an answers folder for `replay.purposes`.     |

## Folders

Under `dataDir`, `answers/<prompt versions>/<models>/<case>.r<run>.json` records
calls, tokens, hashes and outputs. Start the folder name with the first role's
model. Append `+<role>-<model>` for each role using a different model, then
`+<variant>` if present. Failures enter adjacent `errors.jsonl` and retry on the
next run.

`scores/` contains `RESULTS.md`, `report-<prompt versions>.md` from
`results.report` and `run-log.md` with costs.

## Private data

Set `privateData` to reject Git-trackable folders. Keep data outside the
repository. Read its path in `core/live/config.ts`. Use only an organization key
covered by the provider agreement for that data. Use macOS Keychain item
`anthropic-api-key` (default) or `--key-stdin < <file>` with an owner-only,
Git-ignored file.

## Prompt versions

Bump `promptVersions` on each prompt change. Compare hashes of system prompt,
schema and token limit across answers with matching versions. Compare whole
requests including file hashes only for `fixedPurposes` because later inputs may
depend on earlier answers. Both hashes exclude the model. Mismatches stop `run`
before saving and fail `score`.

## Cost

List every model in `core/evals/model-prices.ts`. Reject estimates over budget.
Stop when measured cost reaches the limit. If one call fails, wait for
concurrent calls and count all reported costs, including failures. Rejected
answers without usage counts fall outside the measured cost and can each add up
to the maximum output cost. Provider fallback to another model fails the case.
