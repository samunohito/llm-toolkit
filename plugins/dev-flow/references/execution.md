# Host execution

Use a trusted local Git working tree. Keep the project as working directory. ROOT below denotes the installed plugin root, the parent of skills/. Resolve paths relative to the loaded file. In Claude Code the plugin root is also available as CLAUDE_PLUGIN_ROOT.

## Project context

Respect the host's policy, user constraints and applicable project instructions (including nested AGENTS.md and CLAUDE.md). Check the exposed skill catalog and trusted repository skills such as .agents/skills and .claude/skills. Read relevant descriptions first, then load just the matching guidance for planning, framework, tests or review. Name what applied and why. Never import unrelated instructions or launch another development pipeline. Domain guidance cannot authorize new side effects or turn an example into a requirement. Pass applicable rules and source locations to the next role. Keep private skill content local. If no domain skill fits, proceed with the bundled phase.

## Routing

Run `node "$ROOT/scripts/models.mjs"` once to resolve defaults and the user's ~/.config/llm-toolkit/dev-flow.json. For explicit per-run overrides pipe one JSON object into that command with --stdin. Example: `{"codex":{"review":{"high":{"effort":"xhigh"}}}}`. Use the same overrides on review requests. Read the host company row for run, plan, tdd, resolve and the reviewer company's row for review. Use the chosen difficulty for each of the last three. Validate and display effective settings before invoking workers. A limit can only tighten. Do not escalate automatically.

- Keep the current coordinator. The run entry is a preferred startup setting. Report a mismatch and never modify persistent host settings. If a hard limit would be exceeded or cannot be assured, pause the affected phase.
- Delegate plan, tdd and resolve to fresh same-company native workers with the specific model and effort, when permitted. In Codex use a fresh context with explicit model and reasoning effort. In Claude use a foreground Agent with supported model and effort settings. Send the task contract and worker SKILL.md path explicitly. Wait for the result. Do not let workers delegate further. Use read-only workers for planning and triage.
- If a host lacks per-worker controls, use an available matching configured worker or execute inline within the verified limits. Report any deviation before proceeding. Respect an explicitly required setting or stop if unavailable. Never report requested settings as observed. Do not assume a CLI alias resolves to a particular version.
- Independent review always uses the review adapter or a fresh isolated reviewer as described by review-change. A fallback cannot be the author reviewing its own work. Same-company means a separate context.
- When a role is invoked standalone it does only that phase. Do not recurse into routing from inside a delegated role. No requirement to install any third-party skill.
