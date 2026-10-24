Original Standards P3: **resolved**. [apps/server/src/server-fns/index.ts:69](/Users/christian/.codex/worktrees/t19-notion/patchbay/apps/server/src/server-fns/index.ts:69) registers `inputValidators.catalog.guidance` with the same shared `catalogGuidanceSchema` used by the server function.

New findings: **0 documented-standard violations; 0 heuristic smell findings** across all 12 baseline categories, retaining repository overrides and tooling exclusions.

The generic upstream response change uses fixed, safe 403 capability/resource guidance while preserving the existing credential-rejection category and containment. The updated public MCP test checks distinct 401/403 feedback and zero subsequent provider dispatch before explicit Owner repair. No provider-specific executable branch or retry was introduced.

Inspected the complete exact delta and surrounding registry, response, credential-rejection, test, and documentation context. Checkout remained clean at `72219b42da43c7e66973cced9fcf5dcb084395ac`. No edits, tests, builds, runtime processes, tracker actions, or child agents were used.
