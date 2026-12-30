---
name: review-change
description: Review a planned change independently, checking the original task and test coverage before quality, risk and scope.
---

# Independent change review

As reviewer or for standalone review, obtain the original request, plan, checks and scope, then follow [the reviewer brief](../../references/reviewer.md). No edits or delegation. Flag missing inputs. Never treat the plan as the only source of requirements.

## Coordinating review for run

1. Confirm trust, permissions, [verification](../../references/routing.md#verification), sharing and fresh resolver access. The independent CLI can read surrounding files under its own account. If authority, workspace trust or restrictions are unclear, stop. Do not invoke it if hooks, MCP, settings or policy defeat the restrictions.
2. Prepare the [private handoff](../../references/handoff.md). If clearance or approval fails, stop. From the Git root run `node "$ROOT/scripts/review.mjs" --patch-file "$PATCH" --report-file "$REPORT" < "$REQUEST"`. Choose a new report file directly in the same private run directory for each round.
3. Before launch ensure the host can wait ten minutes per attempt plus overhead (two attempts for cross). Use a tracked background Bash task in Claude Code or a resumable shell session in Codex when needed. Keep its handle, await completion and collect the final status. If sufficient waiting time is unavailable, stop before launch. An early tool yield, notification or empty report file is not completion.
4. Require exit 0, a valid summary with assessment and a completed report. Exit 1 is invalid input/setup, exit 2 means no independent report. Report failures. Only the adapter may switch once from cross to same. Never upgrade limits, rerun on an uncertain outcome or substitute self-review.
5. On cancellation request SIGTERM to the identified adapter and wait for confirmed shutdown. A surviving .review-active.json in the run directory blocks any round or resumption. If adapter or process group termination is uncertain, keep the directory, report its location, the affected process and why sending is withheld, and stop incomplete. Never kill by stale PID alone. Resume only after independently confirming termination and reconciling the prior result. Clean up only after all consumers stop.
6. Freeze the coordinator assessment. Hand the private report path directly to a fresh resolver, never the summary. Follow [after triage](../../references/handoff.md#after-triage).
