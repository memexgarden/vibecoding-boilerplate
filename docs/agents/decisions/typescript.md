# TypeScript, naming, and lint decisions

Use `composite` libraries and project `references` so editors resolve `dist`
exports to source before the first build. Build before `tsc -p`, which reads
`dist`. Install TypeScript and Node types at the root to avoid conflicting
declarations through Vite peers.

- Beyond `strict`, `noUncheckedIndexedAccess` exposes missing values and
  `noImplicitOverride` catches renamed base methods. Server and common use
  `exactOptionalPropertyTypes`. Assigning undefined requires `| undefined`.
- Narrow `unknown`. Strict checks and `typescript/no-explicit-any` reject
  implicit and explicit `any`. Library results such as `JSON.parse` escape
  detection without type-aware lint.
- Limit project names to `APP_NAME` in
  `common/src/features/core/utils/app-name.ts`, root `package.json` and the
  database in `.env.example`. Keep `@app`, `APP_` and `app.test` neutral to
  avoid sync conflicts.
- Prettier keeps formatting consistent across editors, agent hooks and
  pre-commit. oxlint loads the stylistic ESLint blank-line rule and local
  `lint/` plugins through its experimental JS API. Recheck upgrades. Separate
  technology rules from architecture rules. Use the ESLint API so ESLint can run
  the same rules. Cite the architecture guide.
- Only `workers/` disables `unicorn/require-post-message-target-origin` because
  workers can only message their page. Services can also message pop-ups. When
  sending to a worker, give a transfer list, as in
  `worker.postMessage(data, [])`.
- Path checks trace constant local aliases and known spreads. They cannot trace
  method results or unknown spreads. Helpers that supply them must encode their
  values. Encode explicit parameters beside them too.
