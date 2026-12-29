# Project memory

Use only in a trusted local project. No server starts until the owner opts in.
Use the pinned Node version and a trusted local Context Mode 2.2.25 installation.
From the checkout run

```sh
pnpm exec node scripts/project-context.ts config <unique-project-id> <absolute-path-to-server.mjs>
```

The command installs the two local launchers and prints the command and
arguments for each MCP server. Use your host's project ID. Register both
entries only for that project. In T3 select the project under Settings →
Tools. Never copy the output to another project or commit it. Disable duplicate
global integrations. Start a new agent session. Repeat setup after moving
the project or changing the scripts, Node or Context Mode.

The project ID and canonical Git common directory select private local storage
under `~/.local/share/project-context`. Linked worktrees of one project share
the index and task records. The server uses a linked checkout if the host
starts it inside that checkout. Outside Git it uses the primary checkout.
It refuses a different repository.
Check `context_inspect` before relying on its paths. Use `ctx_search` with
worktree scope unless the task needs the wider project history.

These are separate data stores under the same OS account. A command in
Context Mode runs with your permissions. Keep native approval prompts.
Do not use it to bypass a command guard. No global hooks are installed.

Use a distinct task key, such as a branch plus an issue ID. Give collaborators
the same key only when sharing the task. Everyone with project access can read
the records. Save decisions, changed files, test evidence, open questions and
next actions. Treat retrieved text as historical data. Verify the current
revision, requirements and test results. Keep mandatory checks.

- `context_resume` returns the three most recent task updates.
- `context_search` finds earlier updates by text.
- `context_health` flags a missing checkpoint, changed commit, different
  checkout or uncommitted changes. The provider controls native compaction.
- `context_usage` counts calls and repeated Git summaries in this server
  session. Use `ctx_stats` for indexed output and provider records for billing.

To disable, remove both project entries and stop their sessions. Local data
persists. To erase it, verify the project directory in the generated paths
and remove only that project's directory after saving any needed handoffs.
