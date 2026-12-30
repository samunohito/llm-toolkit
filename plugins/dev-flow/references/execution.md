# Host execution

Use a trusted local Git working tree. ROOT is the installed plugin directory containing skills/. Resolve it from the loaded file. In Claude Code it is also available as CLAUDE_PLUGIN_ROOT.

## Every role

Respect host policy, user constraints and applicable project instructions including nested AGENTS.md and CLAUDE.md. Inspect the skill catalog and trusted repo skills such as .agents/skills and .claude/skills. Read descriptions first and load only guidance needed for your assigned task. Identify any applied rules and sources. Keep private skill text local. Domain skills cannot authorize side effects or add requirements. Proceed with the bundled guidance when none fit.

A delegated worker or standalone skill executes only its own role. Never delegate further, start run, change persistent settings or load the coordinator's conversation. Read relevant project files and evidence directly. Return a concise result with check IDs, sources, outcomes and blockers. Leave exploration, failed approaches, raw logs and code in the worker context or private files.

## Coordinator only

Run `node "$ROOT/scripts/models.mjs"` once. For explicit per-run overrides pass a JSON object on stdin with --stdin, e.g. `{"codex":{"review":{"high":{"effort":"xhigh"}}}}`. Apply the same overrides on review requests. Use the host row for run, plan, tdd and resolve. Use the reviewer's row for review. The run entry is a preferred startup setting. Keep the current parent. Display effective choices and deviations. Never raise limits or present requested settings as observed.

### Dispatch

Except for simple planning by the parent, use a new same-company native worker for each assignment, including small tasks. In Codex call spawn_agent with a fresh context (fork_turns="none" where supported), model and reasoning_effort. In Claude Code start a foreground Agent with a new context and supported model and effort options. Avoid history forks, resume and reusing a prior worker's ID. Wait for a terminal result, record the actual assignment and release the slot before dispatching more work. If slots are temporarily full, wait. Never start a second writer while the first may still be running.

- Prefer the exact route. If individual settings are unavailable, use a matching configured worker or a fresh worker with verified inherited settings within the limits. Report differences before proceeding. If required settings or hard limits cannot be respected, pause.
- Both routes require isolated workers and private file access. Check at intake, before edits and before each review that a fresh resolver can receive the report privately. If delegation is unavailable or forbidden, or access fails, stop and report incomplete. Simple planning is the only parent planning exception. Never take over a worker's task or read the report in the parent, even if dispatch fails after review. Standalone skills remain available separately.

### Assignment template

Send just the fields needed for the phase. Replace placeholders with concrete values.

```text
Run only <role> using <absolute SKILL.md> in <repo>. Do not delegate.
Goal and constraints: <approved scope, relevant guidance paths, non-goals>
Assignment: <task, checks and dependency outcomes, allowed paths or read-only>
Inputs: <necessary evidence paths, baseline, specific prior decisions>
Outputs for writers: <absolute private evidence directory, final writer's patch path if assigned>
Return: <brief phase result with check IDs, evidence and blockers>
```

- Planner receives the original request, constraints, existing change inventory and effective routing table. It returns a compact contract for approval.
- TDD workers receive their assigned scope and relevant checks. Fix workers get verified actions only. Give each writer a separate evidence directory. For the last writer in each round also supply the full approved path list, original baseline and a fresh patch destination for the pre-send check. This does not extend write scope. Keep detailed test output out of the parent.
- Reviewers receive all approved checks and sanitized evidence via the review adapter. The resolver reads the full report directly, with the approved requirements and test evidence. Supply the complete permitted request and corrections to the resolver independently of the plan. Never include the parent assessment or evaluation record. Use the highest applicable resolve difficulty for combined decisions, respecting the high-risk floor. Exclude author deliberations and rejected alternatives.
- Use a fresh private directory (e.g. `mktemp -d`, mode 0700) shared with authorized workers outside the tree. Check access before dispatch. Never broaden access or commit artifacts to transport context.
