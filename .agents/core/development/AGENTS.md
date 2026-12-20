## Coding standards

- Get explicit approval before adding any dependency. Unless a recorded
  decision overrides it, prefer established options. Consider maintenance,
  proven use and resource costs. Propose an external option when it fits better.
- A new or changed migration changes the data model, including tables,
  columns or relationships. **Stop before writing code.** Explain the
  change, reason and tradeoffs. Wait for approval.
- Update UI state first. Follow [optimistic UI](../../../docs/agents/optimistic-ui.md)
  where possible. Run business work in `executeTask` or
  [KeyedSavesPlugin](../../../docs/agents/keyed-saves.md) for individual list items.
  Correct failures and show errors at the change.
- Use [Effect](../../../docs/agents/code-architecture.md#effect-for-async-work) for
  new application-owned async work. Convert existing Promise operations
  when changing their behavior. Convert only the affected operation and
  wrap Promise dependencies lazily at the call. Comments, formatting,
  types, mechanical renames and unrelated synchronous changes are exempt.
  Only existing work that needs a separate risky change can defer migration.
  Describe the blocker and link a follow-up issue in the pull request.
- Import defining modules. Avoid barrel exports and deep call stacks.
  Use explicit `types.ts` exports for public feature APIs.
- Keep files under 5,000 tokens (20,000 bytes). Split before adding or
  growing oversized files. The hook and `pnpm run check:file-size` enforce this.
- Use comments and JSDoc only for reasons, constraints and consequences
  the code cannot express. Remove restatements or improve names.
