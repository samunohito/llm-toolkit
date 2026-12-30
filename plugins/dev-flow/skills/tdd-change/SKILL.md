---
name: tdd-change
description: Implement an approved change or accepted fix with test-first development in dev-flow.
---

# Implement a scoped task or accepted correction

Read [host execution](../../references/execution.md) for applicable skills and routes. Use the approved checks and the tdd route for the current work, including fixes. If invoked alone, take the user's explicit task as scope and identify observable checks first.

1. Inspect existing tests and the baseline including user edits. Use the project's runner and conventions. Change only assigned paths. Stop and notify the host if the baseline has moved unexpectedly, the task expands beyond the approved plan or new high-risk impact emerges. Return category, location, reason and whether replanning is needed.
2. Red. Add the smallest test exposing missing behavior. For a defect reproduce the observed failure. Run the focused test and check that the assertion fails for the intended reason, not setup, imports or unrelated failures. Record the evidence before changing behavior.
3. Green. Make the smallest change that satisfies the check. Verify the focused test, then impacted tests. If a new coverage test already passes for correct behavior, inspect that the assertion is meaningful, record that fact and leave behavior alone.
4. Refactor only with passing tests. Remove unnecessary code where the contract is preserved. Repeat for the next check. Run the relevant suite, lint or build and inspect the final delta.
5. For documentation, pure refactors already protected by tests, or changes without a meaningful failing test, explain why and record actual alternative checks. Report blocked verification honestly.

If assigned a patch destination, prepare and inspect the complete patch using [handoff](../../references/handoff.md) after verification. Report the check result without disclosing sensitive content. This is a local check only.

Return a short summary of changed paths, check IDs with test locations and assertions, commands, observed red/green outcomes or exceptions, and blockers. Keep raw logs and diffs out of the reply. Save any detailed evidence only in the designated private evidence directory and return its path. If needed but unavailable, report the blocker. Preserve existing edits. Do not commit, invoke a reviewer or start another workflow.
