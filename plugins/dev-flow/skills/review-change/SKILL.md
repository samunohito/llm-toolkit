---
name: review-change
description: Review a planned change independently, checking requirement coverage before code quality and scope.
---

# Independent change review

There are two distinct uses. When assigned as reviewer, or asked for a standalone analysis in a fresh session, follow [the reviewer brief](../../references/reviewer.md) directly and return the coverage table first, then findings and questions. No edits or further delegation. Obtain the actual plan, checks and scope first. If absent, identify observable requirements with the user instead of assuming completeness.

When coordinating the independent review for run, follow these steps:

1. Use [host execution](../../references/execution.md). Confirm the trusted repo root, company and sharing scope from the approved plan or explicit autonomous run. An explicit same-company choice or a sharing restriction uses same. If company, authority, workspace trust or safe tool restrictions are unclear, do not send anything. Do not run an external CLI if managed hooks, MCP, configuration overrides or local policy would defeat the restrictions.
2. Prepare the request in [handoff](../../references/handoff.md). Select only this run's changes. Confirm the patch against the starting state and current files. Include evidence for every plan ID, domain rules and test results. Keep secrets, private skill text, unrelated changes and raw conversation out. The other company may read surrounding source in this trusted repo. The helper does not implement a filesystem read boundary.
3. From the repository root run `node "$ROOT/scripts/review.mjs" --patch-file "$PATCH" < "$REQUEST"`. This starts one fresh CLI in read-only review mode. With cross it automatically tries the host company's CLI once if the peer fails. Do not launch additional retries. Never install software, change credentials, disable policy or increase budget to make review pass.
4. Check exit status, attempts, report and gaps. Exit 0 means an independent report was received, even when it found failures. Inspect all coverage evidence before findings. Exit 1 means invalid input or setup. Correct the input if possible. Exit 2 means no independent report. Report failed attempts and never silently replace them with self-review. On follow-up send the original check IDs, updated evidence, full scoped delta and the fixes to inspect.
5. Hand back every coverage row, gap, finding and question with its source. Keep a valid zero-finding review distinct from a missing review.
