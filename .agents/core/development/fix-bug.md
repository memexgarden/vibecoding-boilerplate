# Fix a bug

Use this guide when existing behavior is wrong. For new behavior use
[Add a feature](add-feature.md). Load development and testing first. Follow the
[change guide](change.md) for setup and publication. A question about a bug
permits diagnosis only.

**Each fix of a functional bug keeps a regression test in the repository.** It
needs no separate request. A bug is functional when a person or a caller gets a
wrong result, an error, lost data, wrong access or a broken workflow.

## Reproduce

1. State the expected behavior, the actual behavior and the steps between them.
   Search for an open change that fixes the same bug.
2. Reproduce the bug on the base revision with isolated data. A failed startup
   or setup is not a reproduction. If you cannot reproduce the bug, report what
   you tried and what is missing. Do not guess a fix.
3. Find the root cause. A change that only hides the symptom is not a fix.

## Test first

1. Choose the lowest layer that shows the reported failure, as the
   [testing guide](../../../docs/agents/testing.md#functional-bug-fixes) says.
2. Extend an existing test when one covers the behavior. Add a new case or file
   only when none fits. One representative caller covers a shared cause.
3. Run the test before the fix. See it fail for the reported reason and keep
   the message. If an existing test already fails for that reason, use it.

## Fix

1. Make the smallest change that removes the cause. Report other bugs
   separately.
2. Search for other callers and copies with the same cause. Fix them together.
3. See the same test pass without a change to its assertion. Then run the
   other affected tests.
4. Load review and resolve valid findings. Commit the fix and its test together.

## Record the proof

A pull request that fixes a bug has a `## Regression test` section with one of
these forms. `pr:ship` and `pr:push` refuse a fix without it. They
know a fix by a title that starts with "Fix", "Bugfix" or "Hotfix", or by a
`fix/`, `bugfix/` or `hotfix/` branch. A change of only Markdown files needs no
section. The review finds other fixes and judges the test.

| Case                                                            | Lines                                                               |
| --------------------------------------------------------------- | ------------------------------------------------------------------- |
| The change adds or extends a test                               | `Test: <path>` and `Before: <the failure without the fix>`          |
| An unchanged test already failed                                | `Existing test: <path>` and `Before: <the failure without the fix>` |
| Only wording, spacing, color or another visual detail was wrong | `Cosmetic: <before and after evidence>`                             |
| No useful test is possible                                      | `Exception: <reason and other proof>`                               |

Repeat a `Test:` line for each test. A bug in a workflow is never cosmetic, also
when the fix changes only styles, such as a button that nobody can press.

Ask the person before you use an exception. Explain why each layer fails and
what else proves the fix. Time, a small diff or a difficult setup is not a
reason. Write the exception in the description before
the local review, which asks a maintainer to approve it. A later edit of the
description does not start another review.

## Handoff

Give the root cause, the fix, the test, its result before and after the fix,
and what you could not verify. Say "fixed" only after you saw the test fail and
then pass. Wait for a request to publish.
