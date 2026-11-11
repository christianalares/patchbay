Spec: 1 finding.

**[P2] Enforce the selected OAuth recipe when saving app details.** D8 says, “New operations/scopes require a separately reviewed definition revision and explicit application to existing Connections” ([provider-routes-contract.md:7](/Users/christian/.codex/worktrees/t20-gmail/patchbay/docs/design/provider-routes-contract.md:7)) and requires the offline/consent/no-union parameters as “validated fixed provider parameters” (line 61).

The new Gmail recipe declares these restrictions ([gmail.ts:240](/Users/christian/.codex/worktrees/t20-gmail/patchbay/packages/services/src/provider-definitions/gmail.ts:240)), but normal OAuth configuration copies only the catalog guidance before accepting the submitted setup ([upstream-oauth.ts:294](/Users/christian/.codex/worktrees/t20-gmail/patchbay/packages/services/src/upstream-oauth.ts:294), line 827). The new `suggestedSetup` remains an editable default. Consequently, saving JSON with an additional `gmail.modify` scope or `include_granted_scopes=true` requests that authority while retaining the original bundled revision/digest. Removing `metadataEndpoint` also selects synthetic metadata instead of advertised metadata validation (line 317). Catalog-update preparation checks the candidate recipe, but initial setup and normal reconnect bypass that check.

Apply equivalent matching against the pinned catalog alternative before normal configuration network work, while preserving operator app credentials, independent network authorization, and explicit definition forks/updates. Add public rejection cases with zero OAuth traffic.

No additional missing requirements or scope creep found. The authored operations, response bounds, guidance, callback scope separation, lifecycle fixtures, and explicit H3/restore boundaries otherwise match the contracts.

Reviewed clean HEAD `6b2c550` against the fixed baseline, actual diff/source, live issue/comments, and contracts. H3 remains OPEN. No tests, builds, servers, or mutations were performed; the final whole-suite gate remains pending.
