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
- An explicit request of the owner, or of another configured maintainer who is
  the person in the task thread, is their approval of the change that it names.
  When it asked for exactly what a `decision-change` finding reports, approve
  the finding without another question and report it with the words of the
  request. For a finding of the local review run
  `pnpm run review:approve --local <IDs>`, with `--pr <number>` for a pull request
  of someone else, because the local and the CI review number their findings
  separately. A request from anyone else, a side effect, a
  detail that you chose or a finding of another rule still needs their answer.
- Only configured maintainers can approve other eligible findings. Explain each
  rule, quoted text and effect of approval first. The owner can approve
  by ID or kind in the task thread. For the GitHub integration run `pnpm run review:approve <IDs>`
  with the owner's GitHub login only for approved findings. This updates
  the CI review or saves local approval for sign-off. On GitHub reply
  with IDs and the approval source. Never edit the master comment manually
  or check a box to report a fix.

For UI use [UI review](ui-review.md) and the [performance checklist](ui-performance-checklist.md).
For review feedback follow [PR comments](leaving-pr-comments.md).
