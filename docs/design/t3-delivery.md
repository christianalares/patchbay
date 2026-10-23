# T3 — Recover administrator access locally

Implementation for [#12](https://github.com/christianalares/patchbay/issues/12), against baseline `4d023ab179cd948ac0d2b8ed13c26a8a23c0cb57`, in the isolated `t3-owner-recovery` checkout. The checkout was clean before editing. The live parent #1, selected issue/comments/labels and native blocker were read; #11 was closed with all three criteria verified. This follows the [Owner access contract](owner-access-contract.md), [installation contract](installation-contract.md), [backup/restore contract](backup-restore-contract.md), and ADRs 0012/0013/0018.

## Delivered boundary

`patchbay owner recover --data-dir PATH` opens the same private installation and exclusive stopped-server lock as setup/server startup. Existing migration, key and authenticated publication validation runs before recovery. Remote URLs/profiles are rejected. There is no HTTP, loopback, browser or email recovery endpoint. Without an Owner the command returns `SETUP_REQUIRED` and directs the operator to setup/bootstrap.

The interactive terminal warns of revocation, asks for confirmation, offers the existing non-secret identifier, and hides the new password. Unattended recovery requires explicit `--yes --password-stdin`; `--identifier` optionally replaces the identifier. Passwords are not argv/environment inputs, trimmed, or printed. JSON failures remain one structured error on stderr; successful JSON carries non-secret recovery metadata and the revocation warning. Recovery creates no session/token.

The shared operation validates/normalizes the identifier and validates the password, then uses the installed Better Auth `1.7.12` public `better-auth/crypto` `hashPassword` export outside the write transaction. A short synchronous Drizzle transaction replaces the existing Owner user/account credentials, advances Owner generation, deletes its sessions and invalidates bootstrap codes. It preserves the Owner ID and does not change the installation ID, key, publication record or authority epoch. Ordinary recovery does not perform D7's restore reset. No new schema or speculative later-feature table/API is introduced.

Management Credentials, Connections, Access Groups and consumer authorization are later slices. Their concrete preservation/token coverage is not claimed here; #22 must bind Management Credentials to the existing Owner-generation boundary and extend recovery regression coverage. The current recovery transaction changes only Owner credentials/generation, Owner sessions and bootstrap state. Browser help and CLI/README guidance give stop/recover/restart/login instructions.

## Public verification and RED/GREEN evidence

Tests use the built CLI/server with private temporary durable directories, public HTTP login/management/session reads and Playwright. Existing T2 fixtures are reused; no private Owner/database-row assertion, internal collaborator mock, production directory or real credential is used. Faults come from files/process limits.

- The first recovery tracer failed at the absent command (exit 1, 3.4 seconds), then passed (1/1, 6.2 seconds). It checks replacement identifier/password, preservation of password spaces, two revoked old sessions, normal fresh browser login, stable public Owner/installation IDs, unchanged key/publication bytes and no secret output.
- Local-only validation failed with `COMMAND_FAILED` instead of actionable `LOCAL_ONLY`, then passed after explicit URL/profile rejection (1/1, 5.7 seconds). It also exercises required unattended flags, stopped-server lock refusal and absent recovery HTTP/auth reset routes.
- The fault-preservation journey passes invalid identifier/password, missing/wrong key, damaged publication/database and an OS file-size write fault. The old password and session remain usable after restart; a normal retry succeeds and revokes the old authority. Its initial wrong-key expectation was corrected from an invented `KEY_MISMATCH` to the existing uniform `KEY_UNAVAILABLE`; that was a test correction, not a product RED.
- Help failed at the missing supported recovery command, then passed after CLI/browser instructions were added. Without an Owner, recovery leaves setup required and the previous bootstrap code usable. The browser page has no input/reset submission and fits desktop/mobile widths.
- A structured-error assertion exposed plain warning text before JSON on stderr (3.0 seconds). The correction keeps JSON failures parseable and puts the effect warning in the successful machine receipt; interactive/text mode still warns before confirmation. All four recovery tests subsequently passed in 25.5 seconds. Final browser stale-content and password-argv refusal checks were added before the complete suite.

Manual developer QA used a separate private temporary installation through a real PTY. Cancellation returned `RECOVERY_CANCELLED`; confirmation showed the existing identifier default, accepted Enter to retain it, and hid the replacement password. After starting the server, public login rejected the old password (401) and accepted the replacement with the retained identifier (200). No password appeared in terminal output. This is developer QA, not #40 Owner acceptance.

## Checks and independent review

Frozen install passed on Node 24.21.0, pnpm 12.6.0, macOS arm64. Typecheck, lint and build pass. Final full-suite and committed-source independent Standards/Spec reports will be recorded below before handoff. The linked-workspace/cache pipeline is unchanged.

Desktop/mobile recovery screenshots are produced by the public browser test. Visual inspection found no clipping at 1280×900 and 390×844. The final paths and full-suite results are recorded with final delivery evidence. Published release/platform acceptance, real provider/client behavior and subjective Owner acceptance remain separate gates.
