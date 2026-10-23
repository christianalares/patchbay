# Patchbay v1 ticket breakdown

**Status: approved and published on 2026-10-23.** Parent: [Patchbay v1 specification #1](https://github.com/christianalares/patchbay/issues/1). Based on its full body and comments as read before publication on 2026-10-23; at that read, the source was last updated at 2026-10-23T10:10:46Z and had no comments.

The approved plan contains **8 decision gates, 26 implementation slices, and 5 real-world/owner acceptance checks**, published as 39 child issues under #1. D, T, and H are stable planning IDs; each entry below links to its actual GitHub issue. All 20 source user stories are covered. The [implementation handoff](v1-implementation-handoff.md) contains the tracker index and starting instructions.

**Review pass:** Re-ran `to-tickets` on 2026-10-23 after the skills audit and a fresh read of GitHub #1 and its comments. The published spec still matches the saved specification. The pass retained the existing scope and IDs, checked every slice against the spec and accepted ADRs, and verified the dependency graph and story coverage. The owner then approved publication of the breakdown, public testing direction, and label conventions. Unresolved contracts remain explicit decision gates; concrete seams follow those contracts.

## Delivery rules

- Decision gates close with a resolved contract and evidence, not a feature claim. Research should produce a recommendation; compatible routine implementation choices need not become another product interview.
- Implementation slices deliver a narrow working journey through the relevant UI/CLI, shared services, persistence/adapters, and tests. Workspace setup and common helpers belong to the first slice that needs them; there are no separate horizontal database, API, or shared-utils build tickets.
- Publication preparation established the Git checkout and committed the existing design documents and agent rules. T1 still owns the application workspace and runnable installation; preparing the checkout does not implement that slice.
- The approved primary automated direction is a running installation with temporary durable state and controlled upstream HTTP services, driven through public management/MCP interfaces and applicable browser/CLI journeys. Each slice's Verification statement defines its observable checks; prerequisite decision contracts settle concrete interfaces before implementation.
- Each management feature includes its dashboard and CLI behavior as applicable, structured output, safe errors, and retained failed form input. T13 establishes remote CLI transport/authentication; later management features extend it as they land.
- Real provider/client tests and subjective owner acceptance are retained as explicit checks from the start. Fixture success closes only its stated automated criteria, and parent #1 remains open until the agreed implementation and real-world gates are met.
- Dependencies are direct prerequisites rather than a delivery sequence. Later IDs can therefore be prerequisites for provider-specific work. The graph has no cycles or redundant transitive edges.
- Conditional adapter edges and external prerequisites remain unresolved blockers. Resolve them before treating an affected slice as executable; do not guess a provider route or silently omit a real-account check.
- The owner approved publication and preparation for implementation in a new session. Issues remain open and unassigned. Follow the live dependency frontier and the repository delivery workflow; no project board is configured.

The immediate decision frontier is **D1, D4, and D6**. After D1 is resolved, T1 can become the first runnable implementation slice; the entire decision set need not finish first.

## Decision gates

1. **D1 — Settle the installation and durability contract**

   **GitHub issue:** [#2](https://github.com/christianalares/patchbay/issues/2)

   **Blocked by:** None.

   **What it delivers:** Choose the runtime and supported initial platforms, CLI/server assembly, startup configuration, SQLite driver/migrations, durable secret/key custody, and native/container release targets within the accepted stack. Define macOS service login/reboot behavior and unsupported-platform guidance within the [accepted native service scope](v1-spec.md#implementation-decisions).

   **Completion evidence:** Record the chosen contract, startup/failure examples, and proposed public test seam. Resolve security- or product-relevant choices with the owner; ordinary compatible version selection remains implementation judgment.

2. **D2 — Settle owner access and remote management**

   **GitHub issue:** [#3](https://github.com/christianalares/patchbay/issues/3)

   **Blocked by:** D1.

   **What it delivers:** Define first-owner setup, administrator sessions, local recovery authority, remote CLI authentication, origin/proxy trust, and the setup/login/recovery journeys.

   **Completion evidence:** Confirm expected allowed/denied requests, recovery/session effects, and the distinction between local recovery and authenticated remote administration.

3. **D3 — Settle consumer OAuth and enrollment**

   **GitHub issue:** [#4](https://github.com/christianalares/patchbay/issues/4)

   **Blocked by:** D1.

   **What it delivers:** Choose authorization components, MCP URL shape, discovery/registration support, Enrollment Password protection, client/browser-session binding, refresh/revocation behavior, and consumer credential custody.

   **Completion evidence:** Document a protocol-compatible flow and test cases for multiple clients, one group per authorization, resets, and restart continuity. Real-client interoperability remains a later acceptance check.

4. **D4 — Settle tool identity, permissions, and call behavior**

   **GitHub issue:** [#5](https://github.com/christianalares/patchbay/issues/5)

   **Blocked by:** None.

   **What it delivers:** Define discovery/invocation contracts, stable Connection/tool identifiers, result/error forwarding, read-only classification authority, allow/block precedence, changed-tool behavior, timeouts/cancellation, and already-dispatched calls.

   **Completion evidence:** Confirm concrete policy examples, including new and changed tools, unknown classification, cached client lists, and the exact point at which revocation stops new work.

5. **D5 — Settle supported upstream connection profiles**

   **GitHub issue:** [#6](https://github.com/christianalares/patchbay/issues/6)

   **Blocked by:** D1.

   **What it delivers:** Define the supported remote HTTP MCP and OpenAPI subsets, credential inputs, upstream OAuth/app-registration flows, repeated-account grants, refresh/reconnect behavior, and safe provider failures.

   **Completion evidence:** Record supported versus unsupported cases and controlled upstream fixtures. Keep downstream Patchbay OAuth separate from upstream provider authentication.

6. **D6 — Settle catalog data and update trust**

   **GitHub issue:** [#7](https://github.com/christianalares/patchbay/issues/7)

   **Blocked by:** None.

   **What it delivers:** Define versioned Provider Definitions and setup metadata, catalog source/provenance, compatibility rules, refresh/cache behavior, local custom definitions, and explicit application of existing Connection changes.

   **Completion evidence:** Confirm examples for compatible additions, incompatible or untrusted data, outages, and a changed endpoint/auth setup that remains pending until the owner applies it.

7. **D7 — Settle backup and restore security**

   **GitHub issue:** [#8](https://github.com/christianalares/patchbay/issues/8)

   **Blocked by:** D2, D3.

   **What it delivers:** Choose snapshot consistency, encryption and recovery, version compatibility, stale-credential handling, revocation replay rules, and same-origin/changed-origin restoration guarantees.

   **Completion evidence:** Confirm what is restored, what is invalidated, and when reauthorization is required. An old backup must not silently contradict the agreed revocation policy.

8. **D8 — Choose the required provider routes and prerequisites**

   **GitHub issue:** [#9](https://github.com/christianalares/patchbay/issues/9)

   **Blocked by:** D5.

   **What it delivers:** Establish the usable Notion, Gmail, and Calendar routes for the intended accounts, including MCP versus OpenAPI, OAuth app requirements, eligibility, scopes, and account/resource-grant behavior.

   **Completion evidence:** Record evidence and operator prerequisites, then replace conditional adapter dependencies below with actual dependencies. This is a decision/research gate, not proof that the integrations already work.

## Implementation slices

1. **T1 — Start and inspect one Patchbay installation**

   **GitHub issue:** [#10](https://github.com/christianalares/patchbay/issues/10)

   **Blocked by:** D1.

   **What it delivers:** Start the single server from the CLI and inspect readiness/setup status from the dashboard and CLI. Introduce the pnpm/Turborepo workspace and durable startup path as part of this runnable journey.

   **Verification:** Start against a temporary data directory, compare browser/CLI status, restart successfully, and verify actionable failure for invalid startup configuration.

   **Source user stories:** 1, 2, 16.

2. **T2 — Create the owner and protect administration**

   **GitHub issue:** [#11](https://github.com/christianalares/patchbay/issues/11)

   **Blocked by:** T1, D2.

   **What it delivers:** Complete first-owner setup through the agreed browser/CLI flows, sign in and out, and use a protected dashboard and management API with persisted owner state.

   **Verification:** Exercise first setup, repeat-setup rejection, login/logout, restart persistence, rejected unauthenticated administration, and preserved input on failed submission.

   **Source user stories:** 3, 16, 17.

3. **T3 — Recover administrator access locally**

   **GitHub issue:** [#12](https://github.com/christianalares/patchbay/issues/12)

   **Blocked by:** T2.

   **What it delivers:** Recover owner access using the server's local CLI and return to the dashboard with the session effects agreed in D2.

   **Verification:** Lose access, perform authorized local recovery, sign in again, and verify recovery authority and prior-session handling through public interfaces.

   **Source user stories:** 3, 16.

4. **T4 — Manage a named remote MCP Connection**

   **GitHub issue:** [#13](https://github.com/christianalares/patchbay/issues/13)

   **Blocked by:** T2, D5.

   **What it delivers:** Create, inspect, edit, and remove remote MCP Connections in the dashboard and CLI using the initial non-OAuth credential profiles. Probe tools and keep two Connections to one Provider distinct.

   **Verification:** Use two controlled upstream accounts; verify independent credentials and persistence, safe connection errors, preserved input, and no credential disclosure.

   **Source user stories:** 4, 5, 16, 17.

5. **T5 — Manage Access Groups and Connection grants**

   **GitHub issue:** [#14](https://github.com/christianalares/patchbay/issues/14)

   **Blocked by:** T4.

   **What it delivers:** Create and manage groups and explicitly grant whole Connections using All tools. Reuse one Connection across groups and inspect the saved policy in the dashboard and CLI.

   **Verification:** Persist different group grants across restart and show that editing one group does not rewrite another group's policy. Selected/Read-only tool controls arrive in T8.

   **Source user stories:** 8, 16.

6. **T6 — Enroll independent OAuth clients into a group**

   **GitHub issue:** [#15](https://github.com/christianalares/patchbay/issues/15)

   **Blocked by:** T5, D3.

   **What it delivers:** Generate and manage the group's Enrollment Password, authorize multiple clients through the browser flow, and list their separate Client Authorizations. Implement durable protocol state and refresh behavior from D3.

   **Verification:** Drive a controlled OAuth client through discovery, consent, protected MCP initialization, refresh, and server restart. Assert one group per authorization and rejection of consumer credentials at management endpoints.

   **Source user stories:** 10, 16, 17.

7. **T7 — Discover and invoke permitted tools through MCP**

   **GitHub issue:** [#16](https://github.com/christianalares/patchbay/issues/16)

   **Blocked by:** T6, D4.

   **What it delivers:** Search tools and invoke the intended Connection through the agreed MCP contract. Apply current Connection grants at dispatch and forward results/errors according to D4.

   **Verification:** Call distinct same-provider Connections, deny guessed or ungranted identifiers before upstream dispatch, and apply live Connection additions/removals without new consent.

   **Source user stories:** 12, 15.

8. **T8 — Apply live per-tool policies**

   **GitHub issue:** [#17](https://github.com/christianalares/patchbay/issues/17)

   **Blocked by:** T7.

   **What it delivers:** Configure Selected tools, Read-only, and explicit allow/block rules in the dashboard and CLI. Apply updates and new/changed-tool handling to existing clients using D4's rules.

   **Verification:** Cover all three modes, unknown classification, new/changed tools, policy precedence, and cached client catalogs; denied calls must never reach the upstream fixture.

   **Source user stories:** 9, 12, 16.

9. **T9 — Revoke one Client Authorization**

   **GitHub issue:** [#18](https://github.com/christianalares/patchbay/issues/18)

   **Blocked by:** T7.

   **What it delivers:** Revoke a listed client from the dashboard or CLI while other clients in the group continue to work.

   **Verification:** Authorize two clients, revoke one, and prove its subsequent requests/refresh attempts fail while the other client can still invoke tools.

   **Source user stories:** 13, 16.

10. **T10 — Reset an Access Group's access**

   **GitHub issue:** [#19](https://github.com/christianalares/patchbay/issues/19)

   **Blocked by:** T7.

   **What it delivers:** Rotate the Enrollment Password and invalidate group browser sessions and Client Authorizations through one clear dashboard/CLI operation.

   **Verification:** Prove old enrollment, session, access, and refresh authority is rejected according to D3; re-enroll with the new password and leave other groups unaffected.

   **Source user stories:** 14, 16.

11. **T11 — Inspect metadata-only Activity with retention**

   **GitHub issue:** [#20](https://github.com/christianalares/patchbay/issues/20)

   **Blocked by:** T7.

   **What it delivers:** View call time, group/client, Connection/tool, outcome, and duration in Activity and the CLI, with 30-day retention.

   **Verification:** Exercise successful, failed, and denied calls; inspect stored/public history for required metadata and absence of bodies/results/secrets; advance time to verify expiry.

   **Source user stories:** 18, 16.

12. **T12 — Use the CLI as a consumer and continue unattended**

   **GitHub issue:** [#21](https://github.com/christianalares/patchbay/issues/21)

   **Blocked by:** T7.

   **What it delivers:** Authorize the optional client CLI, search/invoke tools with readable or structured output, and retain client credentials using D3's contract. Provide the agreed bot bootstrap and restart journey.

   **Verification:** Restart both the controlled consumer and server, continue tool use without another human login, refresh valid credentials, and surface revoked/expired credentials as failure.

   **Source user stories:** 11, 15, 16.

13. **T13 — Administer an instance with a remote CLI**

   **GitHub issue:** [#22](https://github.com/christianalares/patchbay/issues/22)

   **Blocked by:** T4.

   **What it delivers:** Authenticate as owner against a remote target and use the same management operations as the dashboard/local CLI. New operations must extend both local and remote management as they land.

   **Verification:** Create/update a Connection remotely, reject invalid owner authority, and verify target selection, structured failures, and the explicitly local scope of recovery/service operations.

   **Source user stories:** 16, 17.

14. **T14 — Connect an OpenAPI-described service**

   **GitHub issue:** [#23](https://github.com/christianalares/patchbay/issues/23)

   **Blocked by:** T7.

   **What it delivers:** Import a supported OpenAPI description, configure a named Connection with the available credential profiles, grant it to a group, and invoke its generated tools through Patchbay.

   **Verification:** Run a controlled API end to end, validate supported inputs/results and upstream errors, reject unsupported descriptions clearly, and apply group/tool permissions to generated tools.

   **Source user stories:** 5, 16, 17.

15. **T15 — Authorize and maintain an upstream OAuth Connection**

   **GitHub issue:** [#24](https://github.com/christianalares/patchbay/issues/24)

   **Blocked by:** T4.

   **What it delivers:** Connect an OAuth-protected upstream service, retain credentials on the server, refresh valid grants, and reconnect after grant failure while preserving independent named accounts.

   **Verification:** Use controlled upstream consent/token endpoints to test two accounts, server restart, refresh, revoked grants, callback failure, and safe reconnect feedback. Available adapters consume this same lifecycle.

   **Source user stories:** 4, 6, 17.

16. **T16 — Guide OAuth app setup and copy an agent prompt**

   **GitHub issue:** [#25](https://github.com/christianalares/patchbay/issues/25)

   **Blocked by:** T15, D6.

   **What it delivers:** Guide operator-owned provider app setup, show the current callback/scopes/prerequisites, and copy or print a tailored agent prompt in the dashboard/CLI. Use automatic registration where the supported provider flow permits it.

   **Verification:** Check prompts under different configured origins and setup states; ensure existing secrets, tokens, and Enrollment Passwords never appear; preserve failed setup input safely.

   **Source user stories:** 6, 7, 16, 17.

17. **T17 — Discover catalog providers with offline availability**

   **GitHub issue:** [#26](https://github.com/christianalares/patchbay/issues/26)

   **Blocked by:** T4, D6.

   **What it delivers:** Browse a versioned cached catalog, automatically discover compatible additions, and create Connections from supported definitions while existing cached definitions work during catalog outages.

   **Verification:** Add a compatible definition without an app upgrade, reject untrusted/incompatible input, and demonstrate cached use during an outage. Existing Connection setup changes remain pending.

   **Source user stories:** 19, 16.

18. **T18 — Review and apply provider setup updates**

   **GitHub issue:** [#27](https://github.com/christianalares/patchbay/issues/27)

   **Blocked by:** T17.

   **What it delivers:** Show pending definition changes and let the owner explicitly apply endpoint/auth setup changes to an existing Connection through the dashboard or CLI.

   **Verification:** Confirm refresh alone leaves saved setup unchanged; apply an update successfully and retain an actionable, recoverable configuration when validation or authorization fails.

   **Source user stories:** 19, 16, 17.

19. **T19 — Add the Notion connection journey**

   **GitHub issue:** [#28](https://github.com/christianalares/patchbay/issues/28)

   **Blocked by:** T7, T16, T17, D8.

   **Unresolved conditional blocker:** Add T14 if D8 selects the OpenAPI route.

   **What it delivers:** Ship the chosen Notion definition and setup flow so Notion Private and Notion Work can be configured independently and their tools granted separately.

   **Verification:** Exercise the selected adapter and independent account/resource grants with controlled fixtures. Actual two-account verification is explicitly retained in H2.

   **Source user stories:** 4, 6, 7.

20. **T20 — Add the Gmail connection journey**

   **GitHub issue:** [#29](https://github.com/christianalares/patchbay/issues/29)

   **Blocked by:** T7, T16, T17, D8.

   **Unresolved conditional blocker:** Add T14 if D8 selects the OpenAPI route.

   **What it delivers:** Ship the eligible Gmail provider route, required OAuth setup guidance, credential lifecycle, and permitted tool exposure.

   **Verification:** Exercise the selected Gmail contract and authentication/error cases against fixtures. Actual intended-account verification remains in H3.

   **Source user stories:** 4, 6, 7.

21. **T21 — Add the Calendar connection journey**

   **GitHub issue:** [#30](https://github.com/christianalares/patchbay/issues/30)

   **Blocked by:** T7, T16, T17, D8.

   **Unresolved conditional blocker:** Add T14 if D8 selects the OpenAPI route.

   **What it delivers:** Ship the eligible Calendar provider route with its scopes/setup and independently grantable tools, reusing shared Google app setup where the chosen contract permits.

   **Verification:** Exercise Calendar-specific tools, grants, refresh, and failures against fixtures. This ticket does not wait for the Gmail feature; actual account verification remains in H3.

   **Source user stories:** 4, 6, 7.

22. **T22 — Export an encrypted installation backup**

   **GitHub issue:** [#31](https://github.com/christianalares/patchbay/issues/31)

   **Blocked by:** T9, T10, T15, D7.

   **What it delivers:** Export a consistent encrypted CLI backup including required Connection credentials/key material, groups, owner state, and relevant authorization/revocation state according to D7.

   **Verification:** Export while operating the installation, verify the agreed consistency boundary and decryption protection, and prove the artifact contains required state without plaintext disclosure in ordinary output.

   **Source user stories:** 20, 16.

23. **T23 — Restore and migrate an installation safely**

   **GitHub issue:** [#32](https://github.com/christianalares/patchbay/issues/32)

   **Blocked by:** T22.

   **What it delivers:** Restore the encrypted installation through the CLI and report required callback, credential, or client repairs for same-origin and changed-origin recovery.

   **Verification:** Use a fresh installation to test recovery, wrong-key/corrupt/incompatible input, stale provider credentials, and the agreed old-backup revocation rule. Validate before replacing usable state.

   **Source user stories:** 20, 16, 17.

24. **T24 — Operate the macOS background service**

   **GitHub issue:** [#33](https://github.com/christianalares/patchbay/issues/33)

   **Blocked by:** T1.

   **What it delivers:** Install and manage the macOS background service from the CLI, including status/start/stop/restart/uninstall and the startup behavior chosen in D1. Use the [platform-selected service-manager boundary](../agents/architecture.md#native-service-management), implementing only the macOS backend. Linux and other native service backends are deferred.

   **Verification:** Demonstrate the server continuing after its launching terminal disconnects and verify lifecycle/error behavior. Exercise an unsupported platform through the CLI boundary and verify an actionable failure with no host configuration changes or false success. Any reboot/login-dependent checks are retained explicitly in H5.

   **Source user stories:** 1, 2, 16.

25. **T25 — Run a durable Docker installation**

   **GitHub issue:** [#34](https://github.com/christianalares/patchbay/issues/34)

   **Blocked by:** T4.

   **What it delivers:** Build the selected versioned image and Compose setup so another operator can start the same server with persistent database/key state and configured origin.

   **Verification:** Create a Connection, replace/restart the container using the same volume, and prove it can still reconnect with its retained credentials. Smoke-test the selected image targets.

   **Source user stories:** 1, 4.

26. **T26 — Offer and verify a Railway template**

   **GitHub issue:** [#35](https://github.com/christianalares/patchbay/issues/35)

   **Blocked by:** T25.

   **External prerequisite:** Operator-approved Railway test environment and release/template destination.

   **What it delivers:** Package the same image with a persistent volume, origin/network settings, and readiness configuration as a Railway template.

   **Verification:** Run an authorized disposable template installation and verify Connection/credential persistence across redeployment. Record publication and cloud-test results separately; local Docker success is insufficient.

   **Source user stories:** 1.

## Real-world and owner acceptance checks

These are explicitly separate from agent implementation completion and retain their own acceptance evidence. H5 can review delivered UI/CLI flows without waiting for real-account or third-party-client availability.

1. **H1 — Verify the real bank-statements and memories MCPs**

   **GitHub issue:** [#36](https://github.com/christianalares/patchbay/issues/36)

   **Blocked by:** T7.

   **Unresolved conditional blocker:** Add T15 if either service requires upstream OAuth.

   **External prerequisite:** Operator-supplied endpoints/authentication requirements and authorized test access.

   **What it delivers:** Demonstrate permitted tool use through Patchbay against both of the operator's actual custom MCP services.

   **Verification:** Record both service results, intended group restrictions, and failures without copying private payloads or credentials into issue evidence.

2. **H2 — Verify Notion Private and Notion Work**

   **GitHub issue:** [#37](https://github.com/christianalares/patchbay/issues/37)

   **Blocked by:** T19.

   **External prerequisite:** Two intended Notion accounts/resource grants and operator consent.

   **What it delivers:** Connect both real Notion scopes, grant only the intended Connection to a restricted group, and demonstrate allowed and denied use.

   **Verification:** Record actual account/grant behavior and isolation evidence. Fixture success in T19 does not close this check.

3. **H3 — Verify Gmail and Calendar for the intended account**

   **GitHub issue:** [#38](https://github.com/christianalares/patchbay/issues/38)

   **Blocked by:** T20, T21.

   **External prerequisite:** Eligible intended Google account, configured provider app if required, and operator consent.

   **What it delivers:** Complete real Gmail and Calendar connection/setup and permitted tool use with the selected supported routes.

   **Verification:** Record eligibility, scopes, callbacks, and actual tool results safely; keep either unverified service open rather than treating catalog availability as proof.

4. **H4 — Verify the client matrix and a real unattended consumer**

   **GitHub issue:** [#39](https://github.com/christianalares/patchbay/issues/39)

   **Blocked by:** T8, T9, T10, T12.

   **External prerequisite:** Claude Code, Cursor, Raycast, ChatGPT, a selected bot/client runtime, and the required reachable deployment/accounts.

   **What it delivers:** Demonstrate OAuth and tool use in all four required clients, independent authorization/revocation/reset behavior, and one bot continuing after restart.

   **Verification:** Record each tested client/version and reachability route, including cloud access, plus separate bot restart evidence. Keep failed or unavailable matrix rows visibly open.

5. **H5 — Accept the dashboard, CLI, and native lifecycle experience**

   **GitHub issue:** [#40](https://github.com/christianalares/patchbay/issues/40)

   **Blocked by:** T3, T8, T11, T12, T13, T18, T23, T24, T19, T20, T21.

   **External prerequisite:** Owner review of visual/usability choices and any platform lifecycle checks requiring a login/reboot.

   **What it delivers:** Review the completed setup/connect/enroll/revoke/reset/catalog/activity/restore journeys and CLI parity, agree final styling, and accept documented macOS lifecycle behavior. This review does not wait for the external client/account matrix.

   **Verification:** Record subjective acceptance separately from automated checks. Failed criteria return to the responsible slice or explicit follow-up; they are not removed to close this gate.

## User-story coverage

This records approved scope coverage, not implementation or acceptance evidence. The entries above retain the detailed delivery and verification expectations.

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

## Publication status

The owner approved the breakdown and requested completion of publication and handoff preparation on 2026-10-23. All 39 child issues were created in dependency order under parent #1, with 69 native blocking links and 110 unchecked acceptance criteria. Issue bodies, titles, labels, open/unassigned state, native parent links, and blocker sets were read back and verified. Cross-references use actual issue identifiers; conditional adapter/authentication blockers remain explicit until resolved.

Decision gates use `question`; implementation slices use `enhancement`; real-world/owner acceptance uses `ready-for-human`. The `ready-for-agent` label is available, but no implementation slice received it while its prerequisite decision contracts remain unresolved. See the [tracker conventions](../agents/issue-tracker.md) for promotion rules.

No project board is configured and no board placement is claimed. Parent #1 remains open. Publication does not establish application implementation, provider interoperability, deployment success, or owner acceptance.
