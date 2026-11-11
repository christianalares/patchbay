# Installation Slack app registration delivery — #50 extension

The Owner requested that the Slack app belong to the Patchbay installation,
instead of requiring its Client ID for every workspace Connection. The
[accepted contract](slack-web-api-contract.md) and
[ADR 0026](../adr/0026-installation-slack-app-registration.md) record that change.
Settings → Slack app now saves the public registration once. New canonical Slack
Web API Connections reuse it; each Connection retains its own user grant and
approved app binding. Changing the default affects future bindings. Local forks
and the hosted MCP alternative cannot inherit it.

The fixed implementation baseline is
`6095fbe453f54af7f8e410d8ffba57c9117b7e09`. Final application, test, dependency
and release inputs are `ea0a013ae33089fbe34e6f1a856710220d9f05a2`; subsequent
changes are delivery documentation. Both independent
[reviews](reviews/slack-app-registration-review.md) have zero unresolved findings.

## Verification

| Check | Result |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Pass: nine type tasks, five lint tasks and five build tasks. Final release assembly also passed. Existing informational lint diagnostics remain. |
| Source Slack app and Web API checks | Nine cases passed at `f5f7ac0` in 1.1m. Initial failures exposed invalid-input error mapping and a test's incorrect expectation for the existing missing-setup status; both were corrected. |
| Concurrent default edit | The public HTTP case reproduced a stale successful binding before the revision fence. It passed at `dccdc06` after the fix (10.4s). |
| Final extracted release | Seven focused cases passed at `ea0a013` (47.3s): shared app reuse, restart, existing binding preservation, authorization and mutation boundaries, encrypted backup/fresh restore, stale preparation rejection, dashboard setup and alternative isolation. |
| Live installation | Saved the existing public Slack Client ID in Settings, observed the success message, and verified the shared app summary on the existing `slack.snouts` authentication page without a repeated Client ID form. All 18 Connections and stored credentials/policies were preserved. |

The final package command used the repository CLI Playwright script with two
workers and `PATCHBAY_TEST_CLI` pointing to the extracted archive. Its selection
was `slack-app.spec.ts slack-web-api.spec.ts slack.spec.ts --grep 'one
installation|registration rejects|registration survives|during authorization
preparation|Add Slack uses|local Slack fork|Slack is offered'`. The supported
command-readiness budget was 15 seconds. No full-suite run was started for this
change. Logs and private receipts use `/tmp/patchbay-slack-app-*` outside the
checkout.

## Installed result

The tested archive is
`release/patchbay-0.1.0-slack-app-ea0a013-darwin-arm64.tar.gz`, SHA256
`d19cd5fc953a73d429ca61c9bce05d55c8ed34e30de7a70880c9050b2bd6e7f8`.
All 1,241 deployed symlinks resolve inside the extracted release. The server
was stopped for a private data/service backup before promoting the tested
runtime. The previous runtime is retained. Installation identity, encryption
key, stored records and service configuration matched across the upgrade.

The existing app is now saved as installation registration revision 1. Saving
that public default left all existing Connection, app binding, credential,
Access Group, policy and Client Authorization records unchanged. The server is
ready. No fresh Slack consent was performed for this change, and no acceptance
issue was closed.

The subsequent [Connections setup follow-up](slack-connection-setup-delivery.md)
moves shared Slack app management out of Settings and into Connections.
