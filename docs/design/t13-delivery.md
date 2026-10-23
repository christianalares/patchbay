# T13 remote administration delivery

Issue: [#22 — T13 — Administer an instance with a remote CLI](https://github.com/christianalares/patchbay/issues/22). Fixed starting point: `062d74c37ce9891213d3e518fc1cedc956c77e55`. The live parent, issue/comments, closed native blocker #13, glossary, delivery workflow, applicable guides, D2/ADR 0013 and D7/ADR 0018 were read before implementation. The selected public seam remains a running temporary installation, controlled upstream services, and public browser/CLI/HTTP journeys. The worker uses only its isolated checkout; the integrator owns tracker, PR, push and integration changes.

## Delivered behavior

Settings → CLI access issues a named, separately revocable Management Credential after current-password proof. The complete token is shown once; list/revoke operations expose non-secret metadata. Tokens carry a random public ID and 32 random secret bytes, with a purpose/installation/ID-bound SHA-256 digest, constant-time verification, current Owner ID/generation/epoch, absolute 1–90 day expiry (default 30), revocation and last-used metadata. A generated Drizzle migration adds durable credential storage.

The Hono management adapter accepts exclusive Bearer authority or the existing protected browser session. Cookie-plus-Bearer ambiguity is denied. Shared services recheck durable authority; browser setup/auth/Start boundaries remain browser-only. All current Connection CRUD/probe operations use the same services through online CLI profiles and HTTP. Existing password-authenticated stopped-local commands remain available.

`auth login` uses a hidden prompt or explicit token stdin, validates against the exact canonical origin and installation ID, then saves a private target-bound profile in separate CLI storage. Profile directories/files require owned 0700/0600 storage, regular unlinked files and no final path symlinks. `--cli-dir` isolates state; environment-token use requires an explicit target and no profile. Public installation identity is checked before saved-token transmission; target overrides, authenticated redirects and invalid TLS are refused. Non-loopback HTTP requires explicit enrollment-scoped opt-in. Logout revokes remotely and erases locally; outages erase locally and report unconfirmed revocation.

CLI `credential create/list/revoke` and `owner change/logout-all` match Settings. Sensitive operations require current-password proof on that request. Explicit CLI issuance delivers the one-time token only to a terminal or a new private output file; ordinary JSON excludes it. Owner credential changes atomically advance generation and invalidate all Owner sessions, credentials and bootstrap state, including the caller. Browser logout-all leaves Management Credentials valid. Stopped-local recovery applies complete Owner invalidation while preserving Connection identity/configuration/credentials and installation identity/epoch.

## TDD and focused evidence

Each new public behavior began with a failing public test before its implementation:

- Credential issue/online Connection operation: 404 at absent issuance → GREEN, 1 test 3.3s. The first probe assertion was corrected to the already documented tool-discovery response shape; the earlier missing-endpoint RED remains the feature signal.
- Target-bound profile/all six Connection operations: absent `auth login` returned `COMMAND_INVALID` → GREEN, 1 test 7.8s. Inspect expectation was corrected to include its documented tools field.
- Token alone cannot issue/change authority: 400 for absent password elevation → 403 after explicit request-proof handling; 1 test 3.1s.
- Settings issuance/retained failed input/one-time display/revoke/Owner change: missing Settings link →GREEN, 1 test 5.4s.
- CLI Settings parity/private one-time output: absent credential command →GREEN, 1 test 7.7s.
- Malformed management JSON: 503 →400 `INPUT_INVALID`, no mutation; final focused result follows below.

Supplemental public checks passed all 8 auth/Connection/recovery tests in 34.3s, and 5 target/storage tests in 28.2s. These include two real temporary installations, separate profiles/tokens, wrong-purpose/tampered/unknown/revoked authority, absolute expiry using the existing external process clock, restart continuity, independent revoke, logout-all token continuity, concurrent credential-change single winner, durable shared password throttling, and recovery invalidating two credentials/session while the saved upstream Connection credential still probes successfully. Supplemental checks that began GREEN are verification, not claimed additional RED cycles.

Build, strict typecheck and lint passed before committed review. Final focused/full checks, review reports, UI inspection and packaged-artifact evidence are recorded below when complete.

## Boundaries

Consumer OAuth/MCP authority, Access Groups, backup restore and native service control remain their published slices. Wrong-purpose strings and cross-installation Management Credentials are exercised here; actual future consumer tokens and fresh-epoch restore receive cross-feature regressions when those features exist. No private database assertions, mocked internal services, real provider/client acceptance, cloud deployment, publication or human Owner UX acceptance is claimed. Recovery remains local; #33 is not simulated as successful native control.


## Pre-review checkpoint verification

The focused public suite passed **16/16 in 1.3m**, including the corrected malformed-JSON outcome and explicit invalid-TLS no-HTTP-request observation. `pnpm build`, `pnpm typecheck` and `pnpm lint` passed; `git diff --check` passed. Selected [desktop](artifacts/t13-settings-desktop.png) and [mobile](artifacts/t13-settings-mobile.png) Settings screenshots were deliberately copied from ignored Playwright output and inspected by the worker: labels, forms, credential metadata/actions and narrow-screen wrapping are readable without horizontal clipping. Ordinary runs write only `testInfo.outputPath` screenshots. These are automated developer QA, not #40 Owner acceptance.
