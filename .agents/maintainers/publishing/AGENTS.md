# Boilerplate maintainer CI

When babysitting this repository's own PRs, use draft CI for deterministic
checks unless the person requests local checks. Push the branch and open
a draft before running `pnpm run pr:ship --remote`. For an update to a
ready PR use `pnpm run pr:push --remote`, which returns it to draft.
Exit 2 means wait for draft CI and repeat the same command. Keep focused
regressions, the benchmark and agent review local. Require the review
sign-off before readiness and successful ready CI before merge.
