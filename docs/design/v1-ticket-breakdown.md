# Patchbay v1 ticket breakdown

**Status: proposed for review; no child issues published.** Parent: [Patchbay v1 specification #1](https://github.com/christianalares/patchbay/issues/1). Based on its full body and comments as read on 2026-10-23; the source was last updated at 2026-10-23T10:10:46Z and has no comments.

This draft contains **8 decision gates, 26 implementation slices, and 5 real-world/owner acceptance checks**. D, T, and H identifiers are local review IDs, not GitHub issue numbers. All 20 source user stories are covered.

**Review pass:** Re-ran `to-tickets` on 2026-10-23 after the skills audit and a fresh read of GitHub #1 and its comments. The published spec still matches the saved specification. The pass retained the existing scope and IDs, checked every slice against the spec and accepted ADRs, and verified the dependency graph and story coverage. Test seams, unresolved contracts, and publication conventions remain proposals for this review.

## How to review this plan

- Decision gates close with a resolved contract and evidence, not a feature claim. Research should produce a recommendation; compatible routine implementation choices need not become another product interview.
- Implementation slices deliver a narrow working journey through the relevant UI/CLI, shared services, persistence/adapters, and tests. Workspace setup and common helpers belong to the first slice that needs them; there are no separate horizontal database, API, or shared-utils build tickets.
- The local directory is not yet a Git checkout. T1 includes establishing the repository checkout while preserving the existing design documents; this drafting task does not initialize or push a repository.
- The proposed primary automated seam is a running installation with temporary durable state and controlled upstream HTTP services, driven through public management/MCP interfaces and applicable browser/CLI journeys. Each slice's Verification statement below proposes its observable acceptance check.
- Each management feature includes its dashboard and CLI behavior as applicable, structured output, safe errors, and retained failed form input. T13 establishes remote CLI transport/authentication; later management features extend it as they land.
- Real provider/client tests and subjective owner acceptance are retained as explicit checks from the start. Fixture success closes only its stated automated criteria, and parent #1 remains open until the agreed implementation and real-world gates are met.
- Dependencies are direct prerequisites rather than a delivery sequence. Later IDs can therefore be prerequisites for provider-specific work. The graph has no cycles or redundant transitive edges.
- Conditional adapter edges and external prerequisites remain unresolved blockers. Resolve them before treating an affected slice as executable; do not guess a provider route or silently omit a real-account check.
- Review approval is not permission to implement every issue at once. No new labels, assignments, board changes, or child issues are made by this draft.

The immediate decision frontier is **D1, D4, and D6**. After D1 is resolved, T1 can become the first runnable implementation slice; the entire decision set need not finish first.

## Decision gates

1. **D1 — Settle the installation and durability contract**

   **Blocked by:** None.

   **What it delivers:** Choose the runtime and supported initial platforms, CLI/server assembly, startup configuration, SQLite driver/migrations, durable secret/key custody, and native/container release targets within the accepted stack. Define macOS service login/reboot behavior and unsupported-platform guidance within the [accepted native service scope](v1-spec.md#implementation-decisions).

   **Completion evidence:** Record the chosen contract, startup/failure examples, and proposed public test seam. Resolve security- or product-relevant choices with the owner; ordinary compatible version selection remains implementation judgment.

2. **D2 — Settle owner access and remote management**

   **Blocked by:** D1.

   **What it delivers:** Define first-owner setup, administrator sessions, local recovery authority, remote CLI authentication, origin/proxy trust, and the setup/login/recovery journeys.

   **Completion evidence:** Confirm expected allowed/denied requests, recovery/session effects, and the distinction between local recovery and authenticated remote administration.

3. **D3 — Settle consumer OAuth and enrollment**

   **Blocked by:** D1.

   **What it delivers:** Choose authorization components, MCP URL shape, discovery/registration support, Enrollment Password protection, client/browser-session binding, refresh/revocation behavior, and consumer credential custody.

   **Completion evidence:** Document a protocol-compatible flow and test cases for multiple clients, one group per authorization, resets, and restart continuity. Real-client interoperability remains a later acceptance check.

4. **D4 — Settle tool identity, permissions, and call behavior**

   **Blocked by:** None.

   **What it delivers:** Define discovery/invocation contracts, stable Connection/tool identifiers, result/error forwarding, read-only classification authority, allow/block precedence, changed-tool behavior, timeouts/cancellation, and already-dispatched calls.

   **Completion evidence:** Confirm concrete policy examples, including new and changed tools, unknown classification, cached client lists, and the exact point at which revocation stops new work.

5. **D5 — Settle supported upstream connection profiles**

   **Blocked by:** D1.

   **What it delivers:** Define the supported remote HTTP MCP and OpenAPI subsets, credential inputs, upstream OAuth/app-registration flows, repeated-account grants, refresh/reconnect behavior, and safe provider failures.

   **Completion evidence:** Record supported versus unsupported cases and controlled upstream fixtures. Keep downstream Patchbay OAuth separate from upstream provider authentication.

6. **D6 — Settle catalog data and update trust**

   **Blocked by:** None.

   **What it delivers:** Define versioned Provider Definitions and setup metadata, catalog source/provenance, compatibility rules, refresh/cache behavior, local custom definitions, and explicit application of existing Connection changes.

   **Completion evidence:** Confirm examples for compatible additions, incompatible or untrusted data, outages, and a changed endpoint/auth setup that remains pending until the owner applies it.

7. **D7 — Settle backup and restore security**

   **Blocked by:** D2, D3.

   **What it delivers:** Choose snapshot consistency, encryption and recovery, version compatibility, stale-credential handling, revocation replay rules, and same-origin/changed-origin restoration guarantees.

   **Completion evidence:** Confirm what is restored, what is invalidated, and when reauthorization is required. An old backup must not silently contradict the agreed revocation policy.

8. **D8 — Choose the required provider routes and prerequisites**

   **Blocked by:** D5.

   **What it delivers:** Establish the usable Notion, Gmail, and Calendar routes for the intended accounts, including MCP versus OpenAPI, OAuth app requirements, eligibility, scopes, and account/resource-grant behavior.

   **Completion evidence:** Record evidence and operator prerequisites, then replace conditional adapter dependencies below with actual dependencies. This is a decision/research gate, not proof that the integrations already work.

## Implementation slices

1. **T1 — Start and inspect one Patchbay installation**

   **Blocked by:** D1.

   **What it delivers:** Start the single server from the CLI and inspect readiness/setup status from the dashboard and CLI. Introduce the pnpm/Turborepo workspace and durable startup path as part of this runnable journey.

   **Verification:** Start against a temporary data directory, compare browser/CLI status, restart successfully, and verify actionable failure for invalid startup configuration.

   **Source user stories:** 1, 2, 16.

2. **T2 — Create the owner and protect administration**

   **Blocked by:** T1, D2.

   **What it delivers:** Complete first-owner setup through the agreed browser/CLI flows, sign in and out, and use a protected dashboard and management API with persisted owner state.

   **Verification:** Exercise first setup, repeat-setup rejection, login/logout, restart persistence, rejected unauthenticated administration, and preserved input on failed submission.

   **Source user stories:** 3, 16, 17.

3. **T3 — Recover administrator access locally**

   **Blocked by:** T2.

   **What it delivers:** Recover owner access using the server's local CLI and return to the dashboard with the session effects agreed in D2.

   **Verification:** Lose access, perform authorized local recovery, sign in again, and verify recovery authority and prior-session handling through public interfaces.

   **Source user stories:** 3, 16.

4. **T4 — Manage a named remote MCP Connection**

   **Blocked by:** T2, D5.

   **What it delivers:** Create, inspect, edit, and remove remote MCP Connections in the dashboard and CLI using the initial non-OAuth credential profiles. Probe tools and keep two Connections to one Provider distinct.

   **Verification:** Use two controlled upstream accounts; verify independent credentials and persistence, safe connection errors, preserved input, and no credential disclosure.

   **Source user stories:** 4, 5, 16, 17.

5. **T5 — Manage Access Groups and Connection grants**

   **Blocked by:** T4.

   **What it delivers:** Create and manage groups and explicitly grant whole Connections using All tools. Reuse one Connection across groups and inspect the saved policy in the dashboard and CLI.

   **Verification:** Persist different group grants across restart and show that editing one group does not rewrite another group's policy. Selected/Read-only tool controls arrive in T8.

   **Source user stories:** 8, 16.

6. **T6 — Enroll independent OAuth clients into a group**

   **Blocked by:** T5, D3.

   **What it delivers:** Generate and manage the group's Enrollment Password, authorize multiple clients through the browser flow, and list their separate Client Authorizations. Implement durable protocol state and refresh behavior from D3.

   **Verification:** Drive a controlled OAuth client through discovery, consent, protected MCP initialization, refresh, and server restart. Assert one group per authorization and rejection of consumer credentials at management endpoints.

   **Source user stories:** 10, 16, 17.

7. **T7 — Discover and invoke permitted tools through MCP**

   **Blocked by:** T6, D4.

   **What it delivers:** Search tools and invoke the intended Connection through the agreed MCP contract. Apply current Connection grants at dispatch and forward results/errors according to D4.

   **Verification:** Call distinct same-provider Connections, deny guessed or ungranted identifiers before upstream dispatch, and apply live Connection additions/removals without new consent.

   **Source user stories:** 12, 15.

8. **T8 — Apply live per-tool policies**

   **Blocked by:** T7.

   **What it delivers:** Configure Selected tools, Read-only, and explicit allow/block rules in the dashboard and CLI. Apply updates and new/changed-tool handling to existing clients using D4's rules.

   **Verification:** Cover all three modes, unknown classification, new/changed tools, policy precedence, and cached client catalogs; denied calls must never reach the upstream fixture.

   **Source user stories:** 9, 12, 16.

9. **T9 — Revoke one Client Authorization**

   **Blocked by:** T7.

   **What it delivers:** Revoke a listed client from the dashboard or CLI while other clients in the group continue to work.

   **Verification:** Authorize two clients, revoke one, and prove its subsequent requests/refresh attempts fail while the other client can still invoke tools.

   **Source user stories:** 13, 16.

10. **T10 — Reset an Access Group's access**

   **Blocked by:** T7.

   **What it delivers:** Rotate the Enrollment Password and invalidate group browser sessions and Client Authorizations through one clear dashboard/CLI operation.

   **Verification:** Prove old enrollment, session, access, and refresh authority is rejected according to D3; re-enroll with the new password and leave other groups unaffected.

   **Source user stories:** 14, 16.

11. **T11 — Inspect metadata-only Activity with retention**

   **Blocked by:** T7.

   **What it delivers:** View call time, group/client, Connection/tool, outcome, and duration in Activity and the CLI, with 30-day retention.

   **Verification:** Exercise successful, failed, and denied calls; inspect stored/public history for required metadata and absence of bodies/results/secrets; advance time to verify expiry.

   **Source user stories:** 18, 16.

12. **T12 — Use the CLI as a consumer and continue unattended**

   **Blocked by:** T7.

   **What it delivers:** Authorize the optional client CLI, search/invoke tools with readable or structured output, and retain client credentials using D3's contract. Provide the agreed bot bootstrap and restart journey.

   **Verification:** Restart both the controlled consumer and server, continue tool use without another human login, refresh valid credentials, and surface revoked/expired credentials as failure.

   **Source user stories:** 11, 15, 16.

13. **T13 — Administer an instance with a remote CLI**

   **Blocked by:** T4.

   **What it delivers:** Authenticate as owner against a remote target and use the same management operations as the dashboard/local CLI. New operations must extend both local and remote management as they land.

   **Verification:** Create/update a Connection remotely, reject invalid owner authority, and verify target selection, structured failures, and the explicitly local scope of recovery/service operations.

   **Source user stories:** 16, 17.

14. **T14 — Connect an OpenAPI-described service**

   **Blocked by:** T7.

   **What it delivers:** Import a supported OpenAPI description, configure a named Connection with the available credential profiles, grant it to a group, and invoke its generated tools through Patchbay.

   **Verification:** Run a controlled API end to end, validate supported inputs/results and upstream errors, reject unsupported descriptions clearly, and apply group/tool permissions to generated tools.

   **Source user stories:** 5, 16, 17.

15. **T15 — Authorize and maintain an upstream OAuth Connection**

   **Blocked by:** T4.

   **What it delivers:** Connect an OAuth-protected upstream service, retain credentials on the server, refresh valid grants, and reconnect after grant failure while preserving independent named accounts.

   **Verification:** Use controlled upstream consent/token endpoints to test two accounts, server restart, refresh, revoked grants, callback failure, and safe reconnect feedback. Available adapters consume this same lifecycle.

   **Source user stories:** 4, 6, 17.

16. **T16 — Guide OAuth app setup and copy an agent prompt**

   **Blocked by:** T15, D6.

   **What it delivers:** Guide operator-owned provider app setup, show the current callback/scopes/prerequisites, and copy or print a tailored agent prompt in the dashboard/CLI. Use automatic registration where the supported provider flow permits it.

   **Verification:** Check prompts under different configured origins and setup states; ensure existing secrets, tokens, and Enrollment Passwords never appear; preserve failed setup input safely.

   **Source user stories:** 6, 7, 16, 17.

17. **T17 — Discover catalog providers with offline availability**

   **Blocked by:** T4, D6.

   **What it delivers:** Browse a versioned cached catalog, automatically discover compatible additions, and create Connections from supported definitions while existing cached definitions work during catalog outages.

   **Verification:** Add a compatible definition without an app upgrade, reject untrusted/incompatible input, and demonstrate cached use during an outage. Existing Connection setup changes remain pending.

   **Source user stories:** 19, 16.

18. **T18 — Review and apply provider setup updates**

   **Blocked by:** T17.

   **What it delivers:** Show pending definition changes and let the owner explicitly apply endpoint/auth setup changes to an existing Connection through the dashboard or CLI.

   **Verification:** Confirm refresh alone leaves saved setup unchanged; apply an update successfully and retain an actionable, recoverable configuration when validation or authorization fails.

   **Source user stories:** 19, 16, 17.

19. **T19 — Add the Notion connection journey**

   **Blocked by:** T7, T16, T17, D8.

   **Unresolved conditional blocker:** Add T14 if D8 selects the OpenAPI route.

   **What it delivers:** Ship the chosen Notion definition and setup flow so Notion Private and Notion Work can be configured independently and their tools granted separately.

   **Verification:** Exercise the selected adapter and independent account/resource grants with controlled fixtures. Actual two-account verification is explicitly retained in H2.

   **Source user stories:** 4, 6, 7.

20. **T20 — Add the Gmail connection journey**

   **Blocked by:** T7, T16, T17, D8.

   **Unresolved conditional blocker:** Add T14 if D8 selects the OpenAPI route.

   **What it delivers:** Ship the eligible Gmail provider route, required OAuth setup guidance, credential lifecycle, and permitted tool exposure.

   **Verification:** Exercise the selected Gmail contract and authentication/error cases against fixtures. Actual intended-account verification remains in H3.

   **Source user stories:** 4, 6, 7.

21. **T21 — Add the Calendar connection journey**

   **Blocked by:** T7, T16, T17, D8.

   **Unresolved conditional blocker:** Add T14 if D8 selects the OpenAPI route.

   **What it delivers:** Ship the eligible Calendar provider route with its scopes/setup and independently grantable tools, reusing shared Google app setup where the chosen contract permits.

   **Verification:** Exercise Calendar-specific tools, grants, refresh, and failures against fixtures. This ticket does not wait for the Gmail feature; actual account verification remains in H3.

   **Source user stories:** 4, 6, 7.

22. **T22 — Export an encrypted installation backup**

   **Blocked by:** T9, T10, T15, D7.

   **What it delivers:** Export a consistent encrypted CLI backup including required Connection credentials/key material, groups, owner state, and relevant authorization/revocation state according to D7.

   **Verification:** Export while operating the installation, verify the agreed consistency boundary and decryption protection, and prove the artifact contains required state without plaintext disclosure in ordinary output.

   **Source user stories:** 20, 16.

23. **T23 — Restore and migrate an installation safely**

   **Blocked by:** T22.

   **What it delivers:** Restore the encrypted installation through the CLI and report required callback, credential, or client repairs for same-origin and changed-origin recovery.

   **Verification:** Use a fresh installation to test recovery, wrong-key/corrupt/incompatible input, stale provider credentials, and the agreed old-backup revocation rule. Validate before replacing usable state.

   **Source user stories:** 20, 16, 17.

24. **T24 — Operate the macOS background service**

   **Blocked by:** T1.

   **What it delivers:** Install and manage the macOS background service from the CLI, including status/start/stop/restart/uninstall and the startup behavior chosen in D1. Use the [platform-selected service-manager boundary](../agents/architecture.md#native-service-management), implementing only the macOS backend. Linux and other native service backends are deferred.

   **Verification:** Demonstrate the server continuing after its launching terminal disconnects and verify lifecycle/error behavior. Exercise an unsupported platform through the CLI boundary and verify an actionable failure with no host configuration changes or false success. Any reboot/login-dependent checks are retained explicitly in H5.

   **Source user stories:** 1, 2, 16.

25. **T25 — Run a durable Docker installation**

   **Blocked by:** T4.

   **What it delivers:** Build the selected versioned image and Compose setup so another operator can start the same server with persistent database/key state and configured origin.

   **Verification:** Create a Connection, replace/restart the container using the same volume, and prove it can still reconnect with its retained credentials. Smoke-test the selected image targets.

   **Source user stories:** 1, 4.

26. **T26 — Offer and verify a Railway template**

   **Blocked by:** T25.

   **External prerequisite:** Operator-approved Railway test environment and release/template destination.

   **What it delivers:** Package the same image with a persistent volume, origin/network settings, and readiness configuration as a Railway template.

   **Verification:** Run an authorized disposable template installation and verify Connection/credential persistence across redeployment. Record publication and cloud-test results separately; local Docker success is insufficient.

   **Source user stories:** 1.

## Real-world and owner acceptance checks

These are explicitly separate from agent implementation completion and retain their own acceptance evidence. H5 can review delivered UI/CLI flows without waiting for real-account or third-party-client availability.

1. **H1 — Verify the real bank-statements and memories MCPs**

   **Blocked by:** T7.

   **Unresolved conditional blocker:** Add T15 if either service requires upstream OAuth.

   **External prerequisite:** Operator-supplied endpoints/authentication requirements and authorized test access.

   **What it delivers:** Demonstrate permitted tool use through Patchbay against both of the operator's actual custom MCP services.

   **Verification:** Record both service results, intended group restrictions, and failures without copying private payloads or credentials into issue evidence.

2. **H2 — Verify Notion Private and Notion Work**

   **Blocked by:** T19.

   **External prerequisite:** Two intended Notion accounts/resource grants and operator consent.

   **What it delivers:** Connect both real Notion scopes, grant only the intended Connection to a restricted group, and demonstrate allowed and denied use.

   **Verification:** Record actual account/grant behavior and isolation evidence. Fixture success in T19 does not close this check.

3. **H3 — Verify Gmail and Calendar for the intended account**

   **Blocked by:** T20, T21.

   **External prerequisite:** Eligible intended Google account, configured provider app if required, and operator consent.

   **What it delivers:** Complete real Gmail and Calendar connection/setup and permitted tool use with the selected supported routes.

   **Verification:** Record eligibility, scopes, callbacks, and actual tool results safely; keep either unverified service open rather than treating catalog availability as proof.

4. **H4 — Verify the client matrix and a real unattended consumer**

   **Blocked by:** T8, T9, T10, T12.

   **External prerequisite:** Claude Code, Cursor, Raycast, ChatGPT, a selected bot/client runtime, and the required reachable deployment/accounts.

   **What it delivers:** Demonstrate OAuth and tool use in all four required clients, independent authorization/revocation/reset behavior, and one bot continuing after restart.

   **Verification:** Record each tested client/version and reachability route, including cloud access, plus separate bot restart evidence. Keep failed or unavailable matrix rows visibly open.

5. **H5 — Accept the dashboard, CLI, and native lifecycle experience**

   **Blocked by:** T3, T8, T11, T12, T13, T18, T23, T24, T19, T20, T21.

   **External prerequisite:** Owner review of visual/usability choices and any platform lifecycle checks requiring a login/reboot.

   **What it delivers:** Review the completed setup/connect/enroll/revoke/reset/catalog/activity/restore journeys and CLI parity, agree final styling, and accept documented macOS lifecycle behavior. This review does not wait for the external client/account matrix.

   **Verification:** Record subjective acceptance separately from automated checks. Failed criteria return to the responsible slice or explicit follow-up; they are not removed to close this gate.

## User-story coverage

This is proposed coverage, not implementation or acceptance evidence. The entries above retain the detailed delivery and verification expectations.

| Spec story | Journey | Implementation slices |
| --- | --- | --- |
| 1 | Persistent local/cloud serving | T1, T24, T25, T26 |
| 2 | Foreground and macOS background operation | T1, T24 |
| 3 | Owner login and local recovery | T2, T3 |
| 4 | Independent named Connections | T4, T15, T19, T20, T21, T25 |
| 5 | Generic MCP and OpenAPI services | T4, T14 |
| 6 | Provider authentication and app setup | T15, T16, T19, T20, T21 |
| 7 | Copy an agent setup prompt | T16, T19, T20, T21 |
| 8 | Access Groups and shared grants | T5 |
| 9 | Per-tool permission modes | T8 |
| 10 | Independent client enrollment | T6 |
| 11 | Unattended consumer continuity | T12 |
| 12 | Live permission changes | T7, T8 |
| 13 | Individual client revocation | T9 |
| 14 | Reset group access | T10 |
| 15 | Tool discovery and invocation | T7, T12 |
| 16 | Dashboard/CLI parity and automation | Applies throughout management slices; T13 establishes remote management |
| 17 | Actionable failures and retained form input | T2, T4, T6, T13, T14, T15, T16, T18, T23 |
| 18 | Metadata-only Activity and retention | T11 |
| 19 | Independent catalog updates and cache | T17, T18 |
| 20 | Encrypted export/import | T22, T23 |

Real-world release scenarios remain explicit in H1–H4, and owner UX/native-lifecycle acceptance remains in H5. Those checks do not collapse into fixture success.

## Decisions before publication

Review whether the slices are the right size, whether every blocking edge is necessary, and which entries should be merged or split. Exact public test seams and observable criteria are proposed here for approval, not reported as implemented tests.

If approved, publish individual child issues under parent #1 in dependency order, with native parent/child and blocking links where supported. Retain conditional/decision gates visibly until they are settled, and apply an execution-ready label only to approved bounded slices whose contracts and test seams are settled.

The tracker currently defines a `spec` label but no execution-ready label mapping; `triage` is absent and no triage setup is required for this draft. Proposed publication convention: use `ready-for-agent` for approved, bounded implementation slices with settled contracts/test seams, and `ready-for-human` for the real-world/subjective acceptance checks. Native blocking links still determine the executable frontier; an unresolved decision or conditional adapter edge prevents a slice being marked ready. Decision gates can use the existing `question` label. These conventions are part of this review, and no labels have been created.

No project board is configured, and the last lookup could not verify membership because the CLI credentials lack `read:project`; do not claim board placement succeeded.

Publication does not close parent #1, migrate the tracker, initialize an application, or grant deployment authority beyond the specific work later selected.
