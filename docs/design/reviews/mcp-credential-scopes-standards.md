# Standards review — named MCP credential scopes

Independent agent: `/root/ticket_43/review_standards_43`.
Fixed baseline: `c4973c9e42a75dd59d32f4dfadf7cfdf986ab7d5`.
Production follow-up: `ccaf6de0def2c58b10ac0da3514eeb4192f07110...a0f0f0d6ddf6184baa83cddc3ad88b1bd2a2c762`.

Standards re-review **clear** for `ccaf6de0...a0f0f0d6`, assessed against original baseline `c4973c9e`. HEAD is `a0f0f0d6ddf6184baa83cddc3ad88b1bd2a2c762`; checkout is clean.

Confirmed the initial findings are fixed:

- Candidate-query failures now display an actionable error and retry control.
- Select and confirmation controls have invalid state and associated validation errors.
- Identified multiline callbacks use explicit blocks and returns.
- `addScope` reuses the existing parser.

The new consolidation implementation keeps policy migration in shared services, under the dispatch coordinator and transaction. Its bounded migration, credential-route checks, explicit future-selection acknowledgement, cumulative discovery budget, admission/shutdown handling, and revision checks align with the revised contract and architecture rules. No additional documented-standard violations or actionable baseline smells found.

This was read-only review; no builds or suites run. The opt-in real-provider test's presence does not establish successful Bank Data access. Its actual execution and retained-installation evidence remain required before completion.

## Test-only follow-up

Test-only delta `a0f0f0d6..b7ebda23` is clear. Both credential orders use isolated installations, verify routing through public management inspection, and retain safe-read, mutation-denial, and revocation checks.

No new standards findings. Production review remains clear at `a0f0f0d6`. No builds, suites, or edits performed during this review.

## Restore compatibility follow-up

Standards review **clear** for `b7ebda23..55654320`, against fixed baseline `c4973c9e`. HEAD matches; checkout is clean.

The restore fix preserves the documented validation order: exact released-schema/history checks precede raw historical-row decoding and credential authentication, then committed migrations run. JSON fields use the existing bounded strict parser, SQLite booleans require exact `0`/`1`, and absent scope fields receive compatibility defaults. Heads 21, 22, and the current head remain explicitly supported.

The retained-launcher tests create and export state through genuine older binaries, then verify current restore through public management and provider traffic. Their shared helper removes repeated workflow without introducing speculative abstraction. Fixture edits correctly exclude new read-only summary metadata from strict edit inputs. The renamed malformed-input test matches its new structural failure case; unsupported-keyword coverage remains elsewhere.

The contract clarification now accurately describes invalidation of affected routes and prepared dispatches. No new documented-standard violations or actionable baseline smells found.

No edits, builds, or suites performed. The fresh full-suite gate remains necessary because production restore behavior changed; I have not independently verified its outcome.
