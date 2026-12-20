# Publishing through the bundled GitHub integration

Use this section when the repository uses the supplied GitHub workflow
and targets `origin/main`. Other projects follow the modify-project skill
and their own publishing guide. Never bypass an active hook.

### Pull requests

Open only on request. Use `gh pr create --draft` or the equivalent draft
option. Keep it a draft only on request.
Push to `feature/*` branches unless the person specifically requests a
push to `main`.

- Use `pnpm run pr:ship` to push and mark the draft ready. For later
  pushes to a ready pull request use `pnpm run pr:push`. For babysitting,
  run `pnpm run pr:ready mode` unless the person selects a mode. Use
  `remote-babysit-pr` for remote and `local-babysit-pr` for local. Remote
  mode adds `--remote` to both commands. Both merge `origin/main`, run
  [checks](../../../docs/agents/ci.md#draft-publication-and-readiness) and local
  review, and post sign-off before readiness. Only drafts labeled
  `remote-babysit` run CI. All drafts skip model review.
  Wait for required checks before merging.
  Read browser evidence with `pnpm run pr:ready evidence`.
- When `pr:ship` or `pr:push` refuses, for example because the local review
  has open findings, stop and tell the person why. Make a pull request ready
  or push to one any other way (`gh pr ready`, the GitHub page,
  `git push --no-verify`) only on the person's explicit command for that
  action. Permission to merge past a failed check is not that command.
- Never bypass hooks (except `git push --no-verify` on the explicit command
  above), set `PR_READY_PUSH=1` manually or post or copy
  `agent-review-local-pass` by hand. Only `pr:ship`, `pr:push` or Swamp
  `pr-ship` can post sign-off after `review:local` passes at the head.
  Maintainer sign-off skips CI model runs for that head.
