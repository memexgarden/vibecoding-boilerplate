# Start a change

1. Check status and existing worktrees. Identify the owner's repository and
   intended destination branch. Verify both fetch and push URLs. Prefer the
   configured destination, otherwise the owner's default branch. For local
   work use the intended local branch. Fetch the destination when remote.
2. Follow [Check before new work](sync-source.md#check-before-new-work).
3. Run `pnpm run change start <short-name> <base-ref>` and work only in the
   printed directory. Reuse an existing dedicated worktree for this change.
   Confirm with `pnpm run change status`. Install with
   `pnpm install --frozen-lockfile --prefer-offline`.
4. For standing instructions use [instruction layers](../../core/AGENTS.md#instruction-layers).
   Default to the project. Save a rule in one scope, creating its guide if
   needed. Commit shared rules in their owning repository. Never commit
   personal preferences. Verify discovery after saving. On the
   template itself, put reusable rules in the shared guide for that area.
   Skip app startup and deployment. For other tasks without a running surface
   verify the relevant command or output.
5. For product work follow the setup guide and run `pnpm run dev` with
   isolated local data and ports. Keep it running and share the working
   preview URL as soon as the app responds. Never reuse production data.
