# Compact tool permissions

Owner-approved dashboard follow-up under [#40](https://github.com/christianalares/patchbay/issues/40), following the per-tool policy implementation in [#17](https://github.com/christianalares/patchbay/issues/17). Starting commit: `997a602c64b40b95c5ac5ba3a596dcac55baf9ef`.

The existing dashboard, OAuth, provider and test changes were already uncommitted when this work began. They remain in place and are excluded from this slice's review diff. The implementation slice did not change provider grants or update the running installation; the subsequent Owner-authorized local update is recorded below.

## Approved outcome

Replace the large per-tool cards with a compact table that distinguishes the tool's reviewed effects from its effective access for one Access Group. Explain why unchecked individual selections still permit tools in All tools mode. Preserve the policy semantics in the [tool policy contract](tool-policy-contract.md).

The approved proposal includes a compact mode selector; counts of allowed, denied and unreviewed observed tools; search and effect/access filters; mode-specific inclusion controls and blocks; bulk row actions; and one Save changes bar. Full definition and classification review belongs to the Connection, with an explicit explanation that classification applies to every Access Group using that Connection.

## Implementation

- The table displays authoritative saved decisions and their reasons. Pending edits are marked separately; counters and access badges continue to describe saved access until the Owner saves successfully. Unreviewed effects can coexist with allowed access in All tools.
- Row checkboxes select rows for bulk actions. Selected tools adds a distinct Include checkbox. Group rules use Use group rule or Block; saved selections remain visible when inactive. Definition and classification invalidation remain visible.
- The Connection's tool review page shows the current definition, provider hints, reviewed effect, unavailable/changed-definition feedback, and a route back to the originating group's permissions. Provider hints never establish a trusted classification.
- Drafts retain the original group, definition, observation and classification revisions through background success/failure. Only explicit refresh or confirmed save resets a draft. Refresh explains its discard behavior.
- A bounded shared save operation commits the mode and up to 50 tool edits atomically through the existing dispatch coordinator and SQLite transaction. A stale or foreign edit rolls back the entire save. Existing single-tool writes use the same internal writer. There is no automatic classification, credential change, tool invocation or altered policy precedence.
- The management API and `tool-policy save` CLI use that same operation. Existing individual set/classify commands remain available. Stale tool policy HTTP failures report 409 rather than an unavailable-service status.
- The table scrolls horizontally inside its own container on small screens. Existing theme tokens and generated Base UI/shadcn components supply appearance.

## Verification

The application source reviewed at checkpoint `2ac181e6dff685260df352534e505c7b8825cab4` is unchanged after the full application run. Comparison confirmed 483 application, test, dependency, build and release inputs matched that checkpoint immediately after the run. Subsequent changes affect the test harness, controlled fixtures, screenshot synchronization and documentation only.

- `pnpm typecheck`: passed all 9 tasks. `pnpm lint`: passed all 5 tasks. Final logs: `/tmp/patchbay-tool-policy-final-typecheck.log` and `/tmp/patchbay-tool-policy-final-lint.log`.
- The complete tool-policy regression passed 39 cases in 5.1 minutes, including stale drafts, policy invalidation, atomic saves, CLI parity and denied dispatch. Log: `/tmp/patchbay-tool-policy-regression.log`.
- The final `pnpm test` application suite passed 536 cases with 9 opt-in cases skipped in 50.8 minutes. The overall command then failed in the build-cache harness because its source snapshot attempted to copy the two tracked forms deleted by this implementation. Log: `/tmp/patchbay-tool-policy-full-test.log`.
- The harness now excludes only paths Git reports as deleted. The subsequent `pnpm test:build-cache` passed: 5 cold-build misses and the public Owner journey, then 5 cache hits after a fresh frozen install and the same Owner journey. Log: `/tmp/patchbay-tool-policy-final-cache.log`.
- After the fixture-only updates, both the atomic save case and the compact table case passed. The table fixture explicitly reviews one read-only tool and one mutating tool through the public Owner API and checks the effect filter. Log: `/tmp/patchbay-tool-policy-final-fixtures.log`.
- The compact table case passed again after waiting for the filter popup to close before screenshot capture. Log: `/tmp/patchbay-tool-policy-final-preview.log`.

Initial focused runs exposed a hidden-label mobile overflow, an incorrect test assumption that removed tools disappear from inventory, and the missing stale-policy HTTP status mapping. Those findings were corrected. Removed tools remain visible as unavailable observations; denied calls never reached the controlled upstream.

The [Standards review](reviews/tool-permissions-standards.md) and [Spec review](reviews/tool-permissions-spec.md) found no actionable findings in their supplied source packets and final test-only deltas. The reports retain the tool-access failures and coverage limits; these were source-packet reviews, not independent filesystem or execution reviews.

The [desktop](qa/tool-permissions/desktop.png), [dark](qa/tool-permissions/dark.png) and [mobile](qa/tool-permissions/mobile.png) previews use controlled test data. They do not classify a real Railway Connection. The mobile check verifies that horizontal scrolling belongs to the table rather than the page.

Real-provider acceptance and the remaining Owner/lifecycle criteria in #40 remain separate from controlled browser and protocol evidence.

## Local installation update

On 2026-11-04 the Owner requested that the running instance use this version. `pnpm build` passed, the existing macOS service stopped cleanly, and a private stopped-state data copy and previous release were retained for rollback. The standard release assembler produced the replacement native release, and `patchbay service start` confirmed readiness.

The service is installed, loaded, running and ready with the same installation ID `848fedaf-c07d-4b09-a590-a9ec625158fa` and completed setup. HTTPS readiness and public installation status passed at the existing Tailscale origin. The served compact permissions asset matched both the installed release and workspace build byte for byte (SHA-256 `9bb5202d0b55c6b224f5371b651b2c420fe4ec1168d58f62c61895a77da8a203`). No permission edits or provider calls were used for this check.

Build and upgrade logs: `/tmp/patchbay-tool-policy-live-build.log` and `/tmp/patchbay-tool-policy-live-upgrade.log`. The private rollback location is recorded in `/tmp/patchbay-tool-policy-live-upgrade.json`.
