# Slack messages of CI

## Alert for failed CI on the default branch

Without the [merge queue](ci.md#merge-queue), two pull requests that pass alone can
break `main` together.
`main-ci-alert.yml` finds this fast: after each CI run, `workflow_run` starts
it, and `scripts/main-ci-alert.ts` posts to Slack when the run came from a
push to the default branch (`main` or `master`) and ended in `failure`. A
cancelled run sends nothing. The message has the commit title, the author, the attempt and links to
the run and the commit. Commit text goes to Slack only as `plain_text`, so a
commit cannot mention a channel or a person.

`ci.yml` reads no secret, because pull requests run it, and
`pr-ready-ci.test.ts` makes sure of this. So the alert is a separate workflow.
`workflow_run` runs it from the default branch and it checks out no code of
the CI run.

Setup, once for all repositories of the organization:

1. Create a Slack app from a manifest with the bot scope `incoming-webhook`.
   A manifest cannot turn on incoming webhooks, so turn them on in the app
   settings. Then add a webhook for `#main-branch-ci-alerts`. Slack binds each
   webhook URL to the one channel picked there.
2. Add the URL as the organization secret `MAIN_CI_WEBHOOK_URL` with access
   for all repositories. The same plan limit applies as for
   `BLACK_BOX_WEBHOOK_URL`. A repository outside the organization sets a
   repository secret with that name.

Without the secret, the job logs one line and passes.

## Repository activity in Slack

`repo-activity.yml` runs `scripts/repo-activity.ts`, which posts to the Slack
channel of the repository for these events only:

- A pull request opens, also as a draft, or reopens.
- A pull request closes. The message tells a merge from a close without a
  merge.
- A release is published.

The workflow uses `pull_request_target`, so a pull request from a fork also
gets a message. That event gives the job the secret, so the job checks out
only `scripts` and `.nvmrc` from the default branch. It never checks out the
code of the pull request or the release tag. The script reads the standard
`GITHUB_EVENT_NAME` and `GITHUB_EVENT_PATH`.

Create a separate Slack app for each repository with the `incoming-webhook`
bot scope. Enable incoming webhooks and select the project's activity
channel. Save the URL in that repository's Actions secret
`SLACK_REPO_ACTIVITY_WEBHOOK_URL`. Without the secret, the job logs one
line and passes.
