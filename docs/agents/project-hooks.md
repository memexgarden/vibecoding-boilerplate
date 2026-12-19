# Project hooks

Only a person can change `.agents/project-hooks/` (`personOnly`).
`.agents/hooks/run-project-hooks.ts` reads that directory so project guards
survive sync. Keep `.claude/settings.json`, `.codex/hooks.json` and
`.agents/hooks/` unchanged. An agent must never loosen a guard.

## The contract

The template omits this directory. A person creates
`.agents/project-hooks/hooks.json`.

```json
{
  "preToolUse": [
    { "name": "secret-files", "tools": ["Read"], "script": "guard-secret.ts" }
  ]
}
```

Each entry requires a `name` for the reason prefix and a relative `script`
inside the directory. Optional `tools` matches exact `tool_name` values. Omit it
for every supported tool. Unknown keys fail validation.

Scripts run in order with pinned Node (`process.execPath`) from the repository
root. Read raw event JSON from stdin. The first argument is `claude` or `codex`.
Exit 0. Print nothing to allow or one object to deny or ask. The agent and
person see `reason` prefixed with the hook name, such as `[secret-files]`.

```json
{ "decision": "deny", "reason": "Do not read files under secret/." }
```

## Rules

- The first `deny` stops execution. Otherwise any `ask` requests approval. Codex
  always treats `ask` as `deny`. Claude Code does the same in
  `bypassPermissions` and `dontAsk` modes.
- Claude Code passes `Bash`, `Read`, `Grep`, `Glob`, `Edit`, `Write` and
  `NotebookEdit`. Codex passes `Bash` and `apply_patch`.
- Keep total runtime below 10 seconds. If the agent stops the runner, no denial
  reaches it. Each supported call starts pnpm and Node even without
  configuration. Each matching hook adds a Node process. One measurement took 76
  ms through pnpm and 33 ms with Node alone.

## Choices

A broken guard must deny access. Invalid configuration or output, missing or
external scripts, nonzero exits and hook times above 8 seconds cause denial.
Errors identify the hook and first stderr line. Keep event data out of errors.
