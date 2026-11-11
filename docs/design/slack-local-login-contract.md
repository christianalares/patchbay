# Slack login from a local connector

The Owner approved this extension to [#51](https://github.com/christianalares/patchbay/issues/51): a local connector opens Slack sign-in, transfers one selected session to a remote Patchbay installation, and receives confirmation. It supplements the [session contract](slack-browser-session-contract.md); ordinary MCP enrollment never authorizes Connection administration.

## Flow and authority

`patchbay slack connect --url HTTPS_ORIGIN` verifies the installation's public identity, generates a random proof kept only in local process memory, and opens an Owner dashboard handoff containing an attempt UUID and SHA-256 challenge. No session credential or proof belongs in URLs, argv, logs, browser payloads or files. The Owner explicitly continues in that browser. Only then does the local connector launch the installed SlackCLI with fixed login arguments, normal Slack sign-in and a dedicated browser profile.

The connector publishes bounded workspace/user metadata and a private-store revision, never all sessions. The Owner explicitly chooses one workspace and a Connection name in Patchbay. The connector rereads the private store, rejects a changed revision, and uploads only that selected session over verified HTTPS to the pinned installation. The server checks the selected metadata, verifies Slack identity through the existing bounded import service, and saves installation-encrypted credentials. The dashboard and connector both receive completion. Reconnect pins the existing Connection and revision; account changes require a new Connection. No automatic Access Group grants.

The server keeps at most eight approved attempts in memory for ten minutes, bound to the exact request origin and initiating Owner browser session. An attempt grants only profile publication and one selected import. Proof-bearing client endpoints reject browser cookies, Authorization and Origin headers. Owner mutations retain normal CSRF checks. Expiry, cancellation, Owner revocation and server restart invalidate pending attempts; replay and concurrent completion fail closed. Ambiguous completion is observed through status rather than automatically repeated. Secrets are never returned. CLI subprocess output is suppressed and failures use fixed messages.

## Local installation

On macOS, a one-time `patchbay slack install-helper --url HTTPS_ORIGIN` installs a small URL handler from the same release. Add Slack opens `patchbay-slack://connect?origin=...`; the handler accepts only its explicitly installed origin and installation identity, and starts the same local CLI handoff. It does not proxy ordinary MCP traffic or confer Owner authority. The handler is optional: other platforms can run the connect command. No browser or SlackCLI is downloaded or arbitrary command supplied by a web page is executed. The existing selected-file import and official Slack app OAuth remain available.

## Verification

Use the existing public runtime seam: temporary installations, controlled Slack HTTP fixtures, public CLI/HTTP calls and browser journeys. Verify Owner approval before helper launch, proof/origin/session binding, explicit selection, single-use completion, cancellation/expiry/revocation/restart, changed local files, failed identity verification, safe process failures and reconnect. A controlled external SlackCLI executable may stand in for real Slack login; this cannot establish real-account acceptance. Verify the extracted release and retained local upgrade, then keep real Slack sign-in and channel access separately pending until performed.
