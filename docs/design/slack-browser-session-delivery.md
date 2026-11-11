# Slack browser-session delivery — #51

The Owner requested ordinary Slack sign-in without creating/installing a developer
app or channel bot, and proposed SlackCLI. The
[contract](slack-browser-session-contract.md) and
[ADR 0022](../adr/0022-selected-slack-browser-sessions.md) record the selected route.

The feature was isolated on `codex/slack-browser-session`, against integrated
workspace checkpoint `c74bd5eed803fea1851e30bfa9abb858fdc57890`. That checkpoint
preserves earlier unrelated edits; only the feature delta was applied to the
original checkout. Final application/test/build inputs are
`82b23562786c20a65aead2c630b398cef60ae7e1`; later outcome/QA edits are documentation.

Selected private SlackCLI profile import is available through the protected
dashboard, management CLI and API. Each imported workspace/user gets an encrypted
Connection and eight fixed Slack tools, with live Access Group enforcement and
explicit same-principal reconnect. New Connections receive no consumer grants.
Official Slack app OAuth remains available as an alternate setup.

## Verification

| Check | Outcome |
| --- | --- |
| `pnpm typecheck` | All nine tasks pass. |
| `pnpm build` | All five build tasks pass. |
| `pnpm lint` | Pass; pre-existing informational diagnostics remain. |
| Initial focused Slack/OAuth run | 8/11 pass. The browser case found a missing main landmark, fixed in production. Two fixture assertions used the wrong edit verb and counted auth.test discovery as a tool invocation; fixed to PATCH and actual tool-method counts. Failures remain in `/tmp/patchbay-slack-focused.log`. |
| Focused browser-session checks after review fixes | Seven public journeys pass (1.4m), including archive restore; the final frozen full run below covers the final UI and native-startup changes. |
| Final `pnpm test` at `82b2356` | **549 pass, nine expected skips, zero failures** (52.8m). Both Slack routes pass. |
| Root build-cache regression | One test passes (38.2s): five cold build misses, public Owner journey, fresh frozen install, five cache hits, public Owner journey. The complete root command exits zero. |
| Original checkout integration | All 42 feature paths match reviewed source byte-for-byte. Type/build/lint reuse identical cached inputs. Browser setup and archive-restore smoke: **2/2 pass** (29.8s). The original index is unchanged. |
| Extracted darwin-arm64 release | All seven browser-session journeys pass against the extracted CLI/server, **7/7** (1.5m). All 1,241 deployed symlinks resolve inside the release. |
| Independent review | [Standards and Spec findings resolved](reviews/slack-browser-session-review.md); no remaining actionable findings. |
| UI inspection | [Packaged Slack setup](qa/slack-browser-session/desktop.png) inspected; workspace/user is explicit, app registration is an alternate route. |

The nine skips are Docker Compose, two actual Memories database cases, two real
Bank Data cases, real Memories, two retained historical-launcher fixtures, and
the unsupported-native-platform case on this supported macOS host. They are not
claimed as verified acceptance. Parent #1 remains open.

## Local installation

The tested archive is
`release/patchbay-0.1.0-local-slack-session-20261107t165725953z-darwin-arm64.tar.gz`.
The tested extracted runtime replaced the stable
`release/patchbay-0.1.0-darwin-arm64` directory after a graceful native-service stop
and a complete private stopped-state backup.

Retained identity: `848fedaf-c07d-4b09-a590-a9ec625158fa`, created
`2026-10-25T10:03:33.721Z`. Installation key digest and the identifiers of the Owner,
all **16 Connections**, the **one Access Group**, **15 Client Authorizations**,
and Management Credentials (zero) match before/after. Native service
`io.patchbay.d41bd6ac2befd8c691bcf5a1` is loaded, running and ready. The usual HTTPS
address returns the same ready identity; anonymous Slack profile access returns
401. No Connection or grant was created by the upgrade.

The previous runtime is retained at
`release/patchbay-0.1.0-darwin-arm64-before-slack-session-20261107t165725953z`.
The private complete data/key backup is
`/Users/christian/.patchbay-upgrade-backups/slack-session-20261107t165725953z`.
Local non-secret logs use `/tmp/patchbay-slack-session-*`; private upgrade metadata
and identifiers stay in the private backup.

## Real Slack sign-in remains pending

SlackCLI v0.19.0 arm64 was downloaded from its official GitHub release; SHA256
`1550a99f42575b5578a0ab2fd4434d9737039ca72745574cf785884949298c3f`
matched before installation at `/Users/christian/.local/bin/slackcli`.
`--version` returns `0.19.0`. It remains an external login helper, with the
source/release differences recorded in the [research](slack-authorization-research.md).

The Vivaldi attempt failed with a CDP Network.enable timeout. Native UI access
reported a locked Mac; the Owner was asked to unlock it and complete ordinary
Slack sign-in. A further attempt uses the already installed Chrome-for-Testing
executable and a dedicated `~/.config/slackcli/patchbay-browser-profile`.
No real Slack workspace has been imported and no real channel access or write is
claimed. Finish interactive sign-in, refresh/select the intended workspace in
Patchbay, then verify that workspace separately. Browser-session API support is
unofficial and expired/revoked sessions require explicit reconnect. Issue #51
remains open for that acceptance.
