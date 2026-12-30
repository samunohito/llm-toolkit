---
name: resolve-review
description: Evaluate dev-flow review findings against the original requirements and decide which fixes are justified.
---

# Assess review feedback

Work on the initiating company's side. Do not edit while deciding. Use [host execution](../../references/execution.md) for domain rules. Revisit difficulty per decision. A tiny edit involving a disputed compatibility guarantee can require a high-difficulty decision.

When dispatched by run, read the assigned [report file](../../references/handoff.md) directly. Require a non-null report matching the approved check IDs. Evaluate its evidence independently of the author and reviewer. Read the complete permitted task and corrections independently of the plan. Check for missing requirements and invented ones. Reconcile incomplete findings, missing evidence and risks. Inspect the entire delta when scope is full, including on follow-up. For fixes scope, review changes and regressions while checking every ID. Return concise coverage outcomes without echoing the report.

1. Verify the report is independent and complete for a full workflow. First reconcile each planned check with actual inputs, assertions, outcomes and locations. Treat partial or missing evidence as a candidate even with no findings. Accept alternative verification only when justified and observed. For a mistaken gap, cite equivalent passing evidence. Never silently drop a requirement. Standalone triage may assess individual comments without claiming a full review.
2. Treat reviewer claims as hypotheses. Read the cited code and callers, check the original task and applicable contracts, and reproduce the issue when practical. Separate a plausible scenario from a supported requirement. Combine duplicates. A recommendation in a skill or a reviewer preference alone is insufficient.
3. Consider the cost of the proposed fix, any regressions and whether removal or a smaller change achieves the same goal. Preserve necessary complexity. Do not add infrastructure for invented future users. Explicitly assess justified simplifications.
4. Return a decision table with ID or location, verdict, independent evidence and reason, minimal next action and affected check IDs. Accept only confirmed necessary changes or justified reductions. Reject unsupported, already addressed or out-of-scope suggestions. Defer unresolved decisions and identify what would settle them. A question is not an instruction.
5. For each accepted action return the affected checks, its own TDD difficulty and a brief reason. Assess implementation separately from decision difficulty and the original task. Use low for clear local fixes, medium for ordinary multi-file work, high for compatibility risks or complex interactions. Never rewrite correct code just to force a red test. On follow-up flag outstanding required work as incomplete without initiating another round.

Return evidence for new high-risk impact independently of code corrections (category, location, reason), including issues neither the planner nor reviewer noticed. Keep unsupported risks as open questions. Report events for the parent: fix, id, raise (newly high, never for a repeat of an existing high classification), defer, downgrade (lowered coverage) or unresolved. Include id for a missed requirement even if current code and tests already satisfy it. A clean outcome must account for all original requirements and each check. Never initiate a review or decide whether triage can be skipped.
