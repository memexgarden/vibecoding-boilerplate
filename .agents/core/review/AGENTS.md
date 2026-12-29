# Review

- Before invoking `pnpm run review:local` or `pnpm run pr:ship`, run fast static
  checks on changed files (lint, React Compiler, file size, Effect rules,
  instructions and secrets) and fix mechanical findings such as
  `comment-restates-code` in one commit so dual-model review runs once cleanly.
- Report each `REVIEW` line of the [rendering benchmark](../../../docs/agents/testing.md#rendering-benchmark)
  in the task thread. The flags do not block.
- Report each failed Agent review finding. Fix only valid findings.
  Never rerun to seek a different result. After pushing a fix, reply with
  its commit and passed checks. Resolving line conversations is optional.
- When you ask the person for an approval or for feedback on a change, start
  the message with the request. Give each decision its own section: the rule
  today, the new rule, what changes in practice, the alternative and your
  recommendation. Include decisions that you think an earlier plan approved.
  Never reduce a decision to an ID, a label or a short bullet, and never point
  to an earlier message for its content.
- Only configured maintainers can approve eligible findings. Also explain each
  rule, quoted text and effect of approval first. The owner can approve
  by ID or kind in the task thread. For the GitHub integration run `pnpm run review:approve <IDs>`
  with the owner's GitHub login only for approved findings. This updates
  the CI review or saves local approval for sign-off. On GitHub reply
  with IDs and the approval source. Never edit the master comment manually
  or check a box to report a fix.

For UI use [UI review](ui-review.md) and the [performance checklist](ui-performance-checklist.md).
For review feedback follow [PR comments](leaving-pr-comments.md).
