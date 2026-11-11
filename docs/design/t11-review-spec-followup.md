Actual shell/git checks confirmed cwd `/Users/christian/.codex/worktrees/t11-activity/patchbay`, clean status, HEAD `2d9848ebf4f4a249fa06d5b0139ab1714be51cee`, and prior checkpoint `39c0ac57ae256b2812d0f35930ef6a0e5f21215b`. Reviewed the complete six-file three-dot delta and surrounding source. Live #20/#1 remain OPEN; sole blocker #16 remains CLOSED. No tests or mutations performed.

**Original P2 resolved.** README’s “Unavailable or guessed targets have no resolved labels” boundary now holds for both cases: [consumer-tools.ts:543](/Users/christian/.codex/worktrees/t11-activity/patchbay/packages/services/src/consumer-tools.ts:543) requires current availability for the initial snapshot, and [consumer-tools.ts:568](/Users/christian/.codex/worktrees/t11-activity/patchbay/packages/services/src/consumer-tools.ts:568) discards resolved labels when refresh discovers `TOOL_UNAVAILABLE`. The existing permissive rediscovery check remains unchanged.

The added public test covers newly missing and already unavailable targets, correlation-based history lookup, zero denied effects, and successful direct rediscovery. Inspected logs preserve both genuine RED failures, the targeted GREEN, and the **18/18** Activity/startup matrix.

The startup ownership correction introduces no identified Spec regression. Privacy, retention, outcomes/correlation, authority, no-retry, and dispatch/revocation/reset boundaries remain intact. ADR 0006’s Activity requirement and valid D4 reference remain preserved.

No new missing requirements, unasked scope, or incorrect delta behavior found. **Remaining Spec findings: 0.** The full repository/cache gate remains pending.
