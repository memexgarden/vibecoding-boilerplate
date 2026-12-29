# Publish this change

When the owner says "ship", use one pull request for all work requested in
this thread unless the owner specifies another scope. Reuse the thread's open
pull request. Keep small changes to the same area together, even when each
has its own commit. List each outcome under one `## Intent` heading.

If the thread includes clearly unrelated features and the owner has not
chosen a grouping, propose a split. Give one short line per proposed pull
request. Ask whether to keep them together or split them. Wait for the
answer before you split the work or open a pull request. In all other
cases, proceed without asking.

Before step 1, run `pnpm exec bd search "Harden" --desc-contains "<branch>"`. If
it finds an issue that is not closed, [harden the feature](../development/fast-mode.md#harden-the-feature) first.

1. Load testing, review, publishing and deployment. Confirm destination,
   approvals and deployment prerequisites. Check existing review, merge and
   rollout state before resuming.
2. Merge the base only for a conflict or when the change needs something
   new from it. Without pull request CI, integrate the latest base. Open or
   reuse a draft where supported. Include intent, checks and safe evidence.
   Repeat affected UI and black-box checks after a change.
3. Use the required project or bundled shipping command when it performs
   verification, locally or in draft CI, and reporting. Otherwise run
   `pnpm run publish:verify <base-ref>` on the clean integrated branch.
   This needs local Claude Code and Codex logins. Review any PR text
   separately. Resolve findings and reverify changes. Complete extra
   reporting and wait for required checks and approvals. Never bypass a
   refusal by switching paths.
4. Recheck the head. If it moved, verify again. With pull request CI, a moved
   base needs no update without a conflict. The
   [merge queue](../../../docs/agents/ci.md#merge-queue) or the push to `main`
   tests the combination. Otherwise integrate a moved base and verify again.
   Merge the reviewed head through the host with a merge commit, or add it to
   the merge queue. Only for a local repository without a forge or required CI, use `git merge --no-ff <verified-head>` in the clean
   destination worktree. Confirm both parents and the verified tree.
5. Hand the actual merged revision to the deployment guide. Report the live
   link and outcome or the last completed stage and any blocker.
6. Stop the servers and test environments that you started for this change.
   From another checkout run `pnpm run change clean --apply <worktree>`. It
   keeps the branch, and it refuses a worktree with work that could be lost.
   Report its reason. Never use `git worktree remove --force` or `rm -rf`.
