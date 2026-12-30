---
name: review-change
description: Review a planned change independently, checking requirement coverage before code quality and scope.
---

# Independent change review

There are two distinct uses. When assigned as reviewer, or asked for a standalone analysis in a fresh session, follow [the reviewer brief](../../references/reviewer.md) directly and return the coverage table first, then findings and questions. No edits or further delegation. Obtain the actual plan, checks and scope first. If absent, identify observable requirements with the user instead of assuming completeness.

When coordinating the independent review for run, follow these steps:

1. Use [host execution](../../references/execution.md). Confirm the trusted repo root, company and sharing scope from the approved plan or explicit autonomous run. An explicit same-company choice or a sharing restriction uses same. If company, authority, workspace trust or safe tool restrictions are unclear, do not send anything. Do not run an external CLI if managed hooks, MCP, configuration overrides or local policy would defeat the restrictions.
2. Before each call confirm that a fresh resolver can privately receive the report. Prepare the request and perform the coordinator checks in [handoff](../../references/handoff.md). Use only the last writer's cleared patch. If either check fails, stop before invoking the CLI. Include evidence for every plan ID, domain rules and test results. Keep secrets, private skill text, unrelated changes and raw conversation out. The other company may read surrounding source in this trusted repo. The helper does not implement a filesystem read boundary.
3. Choose a new REPORT path inside the private directory for this round. From the repository root run `node "$ROOT/scripts/review.mjs" --patch-file "$PATCH" --report-file "$REPORT" < "$REQUEST"`. This starts a fresh read-only CLI. With cross it automatically tries the host company's CLI once if the peer fails. Wait for completion. Do not launch additional retries, change credentials, disable policy or increase budget.
4. Check exit status, attempts, counts and gap IDs. Exit 0 means a report was received, even when it found failures. Exit 1 means invalid input or setup. Correct the input if possible. Exit 2 means no independent report. Report failed attempts and never replace them with self-review. On follow-up send the original check IDs, updated evidence, full scoped delta and fixes to inspect.
5. On success pass the report path directly to the fresh resolver. Keep the full report out of the parent context. Counts alone cannot establish completion.
