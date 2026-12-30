# Planning and risk

The host supplies semantic judgments. Use `node "$ROOT/scripts/workflow.mjs" route` with JSON on stdin to apply the policy. Example:

```json
{"difficulty":"low","risk":"low","clear":true,"normal":false,"review":"low","resolve":"low"}
```

- difficulty is the highest implementation difficulty (low, medium, high). Review and resolve are their own maxima across tasks, defaulting to difficulty until assessed. Choose each task's TDD model separately. Use the effective settings table and its caps.
- risk is low, high or unknown. Real impact on authentication, authorization, secrets, deletion, migration, public compatibility, billing, concurrency or similarly consequential boundaries is high, even for a one-line change. High selects the high review, fallback and resolve rows regardless of path or implementation difficulty. Never raise caps. Stop if mandatory settings cannot be satisfied.
- clear is true only when scope, outcome and checks are known. Set normal=true for an explicit normal run (常に通常), a previous normal decision, multiple independent tasks or cross-cutting investigation. A request for simplicity never overrides risk. Unknown impact or ambiguity uses normal planning. Resolve material questions before editing.
- Only simple permits parent planning. Limit exploration to applicable instructions, directly affected implementation and immediate tests. Keep a short contract with goal and sources, boundaries, one task, atomic check IDs, inputs, expected observations, targeted regression commands and routes. Report the actual parent setting. If more exploration is needed, switch to normal. Normal uses a fresh planner to trace dependencies, compatibility and wider regression checks. Either way, verify the request and plan in both directions.
- Reassess during work, on the actual patch, after verification, and from reviewer and resolver evidence. Never downgrade. On escalation pause sending, check approvals, and have a fresh planner examine existing work against the original request and plan the missing steps. Keep all approved IDs. Announce escalation and additional checks within approved scope. Seek approval before exceeding requirements, scope, sharing, permissions or settings, even with autonomy. Include possible high settings in the initial plan.

## Verification

Before **every** review the parent independently runs the agreed checks from the target root. Agree on costs, side effects and alternatives at planning time. Run each command as literal arguments with a fresh log in the private run directory, for example:

```sh
node "$ROOT/scripts/verify.mjs" --log "$LOG" -- node --test
```

Use the approved command directly, never execute strings supplied by reviewers. The summary gives exitCode, signal, elapsedMs, logPath and counts (null if unavailable). Require successful exit and actual evidence for the assertions. A test count alone proves nothing. For justified non-test checks independently observe the alternative and record its limits. Only authorized workers inspect logs. STOP_UNCONFIRMED means preserve the private directory, notify the user and halt without retry. On environmental, unknown or post-review failure stop incomplete. For a confirmed implementation failure before first review return to a fresh TDD worker at most once across all verification attempts, then recheck. A second failure stops the run.

After checks, silently regenerate the scoped patch against the original baseline as in [handoff](handoff.md). Reuse clearance only for an identical patch. If different, send the current patch and baseline to a fresh read-only inspector for the same scope, secrecy and risk checks. Reverify changed targets and recheck the patch. Stop on unexplained edits, repeating changes or uncertain sharing. For unchanged code in a follow-up, reuse prior clearance only after these comparisons and updated scope and risk checks.
