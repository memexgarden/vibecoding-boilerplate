# Confirm releases that were started by hand

Off by default. Use this recipe when a project releases on a schedule and a
release that a person or an agent starts by hand must wait for a person.

A GitHub environment with required reviewers does not cover this case. An agent
on a person's computer uses that person's GitHub login, so it can approve its
own run. The answer has to come from a device that needs the person, such as a
passkey with Touch ID or Face ID.

## Turn it on

1. Set up an [approval service](#the-approval-service).
2. Call the workflow in the first job of each workflow that releases. Write the
   address into the file and not into an Actions variable, so that a change of
   the address needs a review:

   ```yaml
   jobs:
     confirm:
       uses: ./.github/workflows/confirm-release.yml
       permissions:
         contents: read
         id-token: write
       with:
         approval_url: https://approvals.example.com/releases
     publish:
       needs: confirm
       runs-on: ubuntu-latest
       steps:
         - name: Refuse a second attempt
           if: ${{ github.run_attempt > 1 }}
           run: |
             echo "::error::Start a new release instead."
             exit 1
   ```

3. Tell agents in `docs/agents/project/rules.md` that they never start a release
   unless the user asked for that release.

`scripts/confirm-release.test.ts` reads each workflow that calls
`confirm-release.yml`. It fails when a job does not wait for the approval, can
run after a denied one or does not refuse a second attempt.

## Ways around the question

- **A second attempt.** GitHub does not run a passed job again, so "Re-run failed
  jobs" and the button of a single job skip the question. Each job refuses a
  second attempt for this reason.
- **A workflow that starts the release.** Only the event `schedule` passes
  without a question. A run that a workflow starts with `GITHUB_TOKEN` asks,
  because a person can start that workflow. Let a scheduled workflow call the
  release with `uses:` instead, which keeps the event.
- **A changed workflow on a branch.** Someone who can push can start a changed
  copy. Limit the deployment environment to the default branch and keep the
  release secrets in that environment.
- **A timer that looks at the last release.** Let it ignore a failed release that
  a person started. Otherwise a denied one holds back the next automatic one.
- **Another repository that deploys.** Let it check who started the release, too.

## The approval service

The job sends `POST` to the address with the JSON fields of `ReleaseRequest` in
`scripts/confirm-release.ts`. It repeats the request every 5 seconds until the
answer changes. The response is `{ "answer": "pending" }`, or `approved`,
`denied` or `expired`. The service must:

- Verify the bearer token as a GitHub OIDC token: signature, issuer, expiry and
  the audience, which is the origin of the address. Accept only the expected
  `repository`, `ref` and `job_workflow_ref`.
- Take the run and the commit from the token, not from the body. The body only
  helps to describe the request.
- Keep one request for each run and attempt. A repeated call reads its answer.
- Notify the person and accept an answer only with their passkey and user
  verification, for this request only. The caller must never be able to answer.
- Show who started which release with a link to the run, in its own words.
- Let an unanswered request expire after less than 10 minutes.

A service in a private network needs a step in `confirm-release.yml` that joins
the network before the last step. The template owns this file, so a person first
takes it over with `template:sync own`, as [Sync](../sync.md) describes.
