---
name: plan-change
description: Plan a dev-flow change with traceable acceptance checks and per-phase difficulty. Use for planning only or as the first development phase.
---

# Plan a change

Read [host execution](../../references/execution.md) for skills and routes. This phase is read-only. Work from the user's request, repository contracts, tests and existing behavior. Separate confirmed facts, proposed choices and questions. Ask the host to clarify only material uncertainties. Do not invent requirements.

Return a compact contract to the host:

- Goal, sources, boundaries and non-goals, relevant existing changes, compatibility constraints, applicable project and domain skills.
- Requirements R1… and a list of atomic, uniquely identified checks. Use one ID for each distinct outcome even when a single test exercises several. Cover each requirement and planned deliverable. Map every ID to its source, inputs, expected observable result, planned test or reasoned alternative, and command. Include relevant boundaries, failure behavior and preserved state. Avoid speculative cases.
- Ordered tasks with affected paths, dependencies and smallest test-first increments. Verify the list against the original request in both directions.
- Assess TDD, review and decision difficulty independently per task. Low for isolated, clear, easily exercised work. Medium for ordinary multi-file changes with known interfaces. High for interactions across boundaries, migration, compatibility risk or substantial uncertainty. Explain each briefly. Select the corresponding model and effort for each role, including review target and fallback. Plan itself uses the fixed plan route.
- Explain what will be shared and which evidence constitutes completion. Return the plan without making edits or invoking implementation. The host handles approval.

For a combined review, use the highest review difficulty among included tasks. Keep TDD and resolution task-specific. For example, "reject an eleventh item without data loss" needs separate checks for saving the tenth, returning failure on the eleventh and keeping the original contents intact.
