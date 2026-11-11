# Slack local login delivery

Issue [#51](https://github.com/christianalares/patchbay/issues/51), extended by the Owner on 2026-11-07. Starting point: `d0dd1a579b8ed8b9e84519c8008afc24defb47b1`. The [contract](slack-local-login-contract.md) and [ADR 0023](../adr/0023-local-slack-login-handoff.md) record the approved local-capture/remote-save flow.

## Implementation

The local `slack connect` command pins installation identity, generates an ephemeral proof, opens Owner setup, waits for approval, launches SlackCLI with fixed arguments, publishes workspace metadata, and transfers only the explicitly selected private-store session. Status confirms completion without retrying an ambiguous upload. The optional macOS URL handler is built into the CLI release and installed once for a single target; browser-supplied links cannot select an executable or another installation.

Shared services bind at most eight ten-minute attempts to an exact origin and Owner browser, enforce proof/phase/selection checks, recheck expiry and authority before credential commit, and reuse encrypted Slack import and fixed tools. Dashboard setup, reconnect, polling and Owner-login return routing share those contracts. Existing selected-file import, official OAuth and consumer permissions remain available.

## Verification

Public runtime red/green checks preserve the initial absent endpoint/command failures, waiting-process cancellation failure, expiry-during-verification failure, and cancelled-attempt capacity failure in `/tmp/patchbay-slack-local-*-red.log`. Corrected behavior passes all eight new cases (1.6m). An earlier combined run passes all 13 then-current new/existing Slack cases (2.6m). Current typecheck passes 9/9; build passes 5/5; lint passes 5/5 with inherited informational diagnostics. The macOS native launcher compiles as arm64 Mach-O. Fixture [desktop QA](qa/slack-local-login/desktop.png) was inspected.

Independent [Standards and Spec reviews](reviews/slack-local-login-review.md) of implementation `01d8c90afd0bd1cc9ee329c4488625086348dd1b` both report zero actionable findings.

The frozen final `pnpm test` run at `b57ec868031169c9633bdb40226296e48d9f2397` finished with **556 passed, 9 expected external/platform skips, 1 failed** (53.8m). All eight new handoff cases and all existing Slack cases passed. The existing upstream OAuth reconnect journey failed before its reconnect assertions because its Authentication link locator also matched Manage authentication. The original failure is preserved in `/tmp/patchbay-slack-local-full.log` and `/tmp/patchbay-slack-local-full-upstream-selector-error.md`; this is not a clean whole-suite result.

Test-only revision `9947b0b207459f430e4671bd29f12094cded5bec` adds exact-name matching to that locator. Both independent reviewers found no issue with the correction; every assertion remains intact. The entire affected journey passes (1/1, 12.4s). The separate `pnpm test:build-cache` passes both the cold-build and fresh-install cached-build public Owner journey (39.6s). Typecheck and lint pass again after the correction. The first follow-up invocation used an over-anchored filter and found no tests; its log is preserved separately from the successful affected-journey result. Application, dependency, build and release inputs are byte-identical to the frozen implementation.

The feature delta was applied to the original checkout, with all 39 changed files matching the managed worktree and the original index tree preserved. Its typecheck, build and lint pass; focused public handoff plus encrypted restore journeys pass (2/2, 28.8s).

## Package and local installation

The retained darwin-arm64 archive `patchbay-0.1.0-local-slack-login-20261107t190248433z-darwin-arm64.tar.gz` was assembled from `9947b0b207459f430e4671bd29f12094cded5bec`, extracted into the original checkout's release directory, and tested there through `PATCHBAY_TEST_CLI`. All **15/15** new and existing Slack journeys pass (3.3m). All 1,241 symlinks resolve inside the release, and its executable native helper is present. Evidence: `/tmp/patchbay-slack-local-package{,-inspection}.json` and `/tmp/patchbay-slack-local-package-tests.log`.

The local service now runs that extracted release at its stable canonical path. A complete private stopped-state data backup and the previous release were retained before replacement. The ready installation preserves its identity, creation timestamp, installation key and exact record identities: one Owner, 16 Connections, one Access Group, 15 Client Authorizations and no Management Credentials. Upgrade receipt: `/tmp/patchbay-slack-local-upgrade.json`; backup suffix: `slack-local-login-20261107t190248433z`.

The macOS helper was installed for the existing HTTPS installation using the current canonical runtime, installed SlackCLI v0.19.0 and existing Chrome for Testing. Its configuration and runner files are owned and private. Actual dashboard navigation, **Sign in to Slack**, the browser's external-application prompt, native launch and the protected **Continue to Slack** handoff were verified in Vivaldi. Owner sign-in succeeded with the browser's existing credentials. No new Slack permission was approved and no session was uploaded during this launcher check. The waiting verification processes were stopped and the browser returned to Add Slack so the Owner can start a fresh attempt.

Real Slack sign-in, explicit intended workspace/user selection and actual channel access remain Owner acceptance. Controlled login executables prove the implemented flow, not real Slack access. No new Slack Connection or Access Group grant was created by this extension's installation check. Issue #51 and parent #1 remain open for acceptance. This is a local installation update; no remote release or main-branch publication was performed.
