---
name: resolve-review
description: Evaluate dev-flow review findings against the original requirements and decide which fixes are justified.
---

# Assess review feedback

Work on the initiating company's side. Do not edit while deciding. Use [host execution](../../references/execution.md) for domain rules. Revisit difficulty per decision. A tiny edit involving a disputed compatibility guarantee can require a high-difficulty decision.

When dispatched by run, read the assigned [report file](../../references/handoff.md) directly. Require a non-null report matching the approved check IDs. Evaluate its evidence independently of the author and reviewer. Return concise coverage outcomes and decisions without echoing the report.

1. Verify the report is independent and complete for a full workflow. First reconcile each planned check with actual inputs, assertions, outcomes and locations. Treat partial or missing evidence as a candidate even with no findings. Accept alternative verification only when justified and observed. For a mistaken gap, cite equivalent passing evidence. Never silently drop a requirement. Standalone triage may assess individual comments without claiming a full review.
2. Treat reviewer claims as hypotheses. Read the cited code and callers, check the original task and applicable contracts, and reproduce the issue when practical. Separate a plausible scenario from a supported requirement. Combine duplicates. A recommendation in a skill or a reviewer preference alone is insufficient.
3. Consider the cost of the proposed fix, any regressions and whether removal or a smaller change achieves the same goal. Preserve necessary complexity. Do not add infrastructure for invented future users. Explicitly assess justified simplifications.
4. Return a decision table with ID or location, verdict, independent evidence and reason, minimal next action and affected check IDs. Accept only confirmed necessary changes or justified reductions. Reject unsupported, already addressed or out-of-scope suggestions. Defer unresolved decisions and identify what would settle them. A question is not an instruction.
5. For each accepted action return the affected checks, its own TDD difficulty and a brief reason. Assess implementation separately from decision difficulty and the original task. Use low for clear local fixes, medium for ordinary multi-file work, high for compatibility risks or complex interactions. Never rewrite correct code just to force a red test. On follow-up flag outstanding required work as incomplete without initiating another round.
