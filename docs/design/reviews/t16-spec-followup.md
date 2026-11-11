No remaining or new Spec findings.

Verified the actual checkout is clean at `2196b1a74b124b3c5fca1870a209b24dc6365152`, both ordered commits match, and the exact delta from `6a174dea842a449db980069c3845d97ee7619280` is nonempty. Refetched live #25/#1 and native blockers; the issues remain open and #24/#7 remain closed. The original Spec report is preserved separately verbatim.

The original **P2 is resolved**. [oauth-guidance.ts:166](/Users/christian/.codex/worktrees/t16-oauth-app-setup/patchbay/packages/services/src/oauth-guidance.ts:166) now generates actions by state: saved apps authorize, pending flows finish/cancel, connected grants have no remaining setup actions, and origin repair/reconnect retain appropriate review steps. Provider recipe text remains separate, escaped, and delimited as untrusted reference in prompts.

The new public regression follows saved → staged/pending → connected and asserts exactly one registration. Inspected RED/GREEN logs confirm reproduction followed by 1/1 passing; the focused log records 11/11 passing. These results were inspected, not independently rerun.

Retaining all original issue, contract, security, scope and public-seam obligations, I found no additional missing, extra or incorrectly implemented behavior in this delta.

This follow-up was read-only: no edits, builds, tests, runtime jobs, tracker writes, sessions or agents. The complete post-review root suite/cache gate remains pending.
