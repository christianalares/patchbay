# Patchbay v1 implementation handoff

The owner approved the 39-issue breakdown and requested publication and a handoff for a new implementation session on 2026-10-23. All issues are published; the application is not yet implemented.

Implementation update (2026-10-23): D1 (#2) is resolved in the [accepted installation contract](installation-contract.md) and [ADR 0012](../adr/0012-installation-key-custody-and-lifecycle.md). T1 (#10) supplies the initial runnable workspace; see its [delivery record](t1-delivery.md) and live issue for current verification/review state. The index and publication status below preserve the original publication snapshot. Continue from live blockers, not that historical state.

D2 (#3) now has a recorded [owner access and remote management contract](owner-access-contract.md) and [ADR 0013](../adr/0013-local-owner-bootstrap-and-separate-management-credentials.md). Consult the live issue for gate state; the contract does not claim owner authentication, local recovery, or remote CLI implementation.

D3 (#4) now has a recorded [consumer OAuth and enrollment contract](consumer-oauth-contract.md) and [ADR 0014](../adr/0014-group-bound-consumer-oauth.md). Consult the live issue for gate state; selected components and public verification expectations do not establish implemented enrollment, client interoperability, or bot continuity.

D4 (#5) now has a recorded [tool discovery, policy, and invocation contract](tool-policy-contract.md) and [ADR 0015](../adr/0015-tool-discovery-and-live-dispatch-policy.md). It settles identity/fingerprints, Owner classification, mode/block precedence, dispatch races, forwarding, and bounded execution, with concrete T7/T8 scenarios. Consult the live issue for gate state; no tool runtime or provider/client acceptance is claimed.

D5 (#6) now has a recorded [upstream profiles contract](upstream-profiles-contract.md) and [ADR 0016](../adr/0016-bounded-upstream-profiles-and-connection-credentials.md). It settles MCP/OpenAPI subsets, Connection credential isolation, owner-bound upstream OAuth, refresh/reconnect, network authority, schema work bounds, and the SDK's final outbound dispatch seam, with T4/T14/T15 fixtures. Its isolated component probe does not implement these features or establish real-provider compatibility. D8 retains required provider routes/prerequisites.

D6 (#7) now has a recorded [catalog data and update trust contract](catalog-contract.md) and [ADR 0017](../adr/0017-authenticated-catalog-data-and-explicit-connection-updates.md). It settles versioned definitions/setup data, explicitly pinned source trust, compatibility, automatic compatible additions, cached offline use, local forks and revision-safe Owner application, with T16/T17/T18 public scenarios. Configured-source fixtures need no public feed; any later official default needs actual publication and authentic trust information. This is a decision, not implemented catalog behavior or provider acceptance.

D7 (#8) now has a recorded [backup and restore contract](backup-restore-contract.md) and [ADR 0018](../adr/0018-restore-with-fresh-local-authority.md). It settles consistent encrypted export, fixed format/KDF/version limits, stopped fresh-directory validation/publication and mandatory authority/provider/catalog repair. Every restore requires fresh local/client authority even at the same origin; ordinary restart retains continuity. Primitive/API probes establish feasibility only. T22/T23 retain implementation/public tests and H5 retains Owner restore acceptance.

D8 (#9) now has a recorded [required provider routes and prerequisites contract](provider-routes-contract.md). It selects bounded release-owned OpenAPI REST projections for Notion internal integrations and Google Gmail/Calendar OAuth, with exact initial read/search operations, app/scope/account prerequisites, resource and grant coupling, refresh/expiry limits and public fixtures. T19/T20/T21 each require OpenAPI T14 (#23); upstream OAuth T15 (#24) is already required through T16 (#25). The route decision needs no new adapter behavior or ADR and establishes no real account/consent evidence; H2/H3 remain required.

## Read first

1. Root [AGENTS.md](../../AGENTS.md), the [delivery workflow](../agents/workflow.md), and relevant architecture/dashboard/data-access/code-style guides. `CLAUDE.md` links to the same root instructions.
2. The current [specification #1](https://github.com/christianalares/patchbay/issues/1) and comments. The [local spec](v1-spec.md) mirrors its published body.
3. Root [CONTEXT.md](../../CONTEXT.md), accepted [ADRs](../adr), and the selected issue’s live body, comments, and native blockers.
4. The [approved breakdown](v1-ticket-breakdown.md) for scope, story coverage, conditional blockers, and separate acceptance checks.

## Start here

Begin with **D1 — installation and durability contract**, [#2](https://github.com/christianalares/patchbay/issues/2). It has no blockers. Settle the runtime/platform, release assembly, SQLite driver/migration, durable secret custody, and lifecycle contracts within the accepted stack. Record decisions and evidence, then close that gate.

Once D1 is resolved, **T1 — start and inspect one installation**, [#10](https://github.com/christianalares/patchbay/issues/10), is the first implementation slice. Use `implement` and `tdd` at the approved public seam, then `code-review` against the captured starting commit. The repository workflow explains the checkpoint needed by the installed reviewer.

D4 [#5](https://github.com/christianalares/patchbay/issues/5) (tool identity/permissions/call behavior) and D6 [#7](https://github.com/christianalares/patchbay/issues/7) (catalog format/trust/updates) are also initially unblocked decisions and can be resolved independently.

Accepted product and code conventions already exist. Do not restart the product interview or change SQLite/Drizzle, pnpm/Turborepo, the shared-service boundary, or the accepted dashboard conventions by copying another project. Make routine compatible choices autonomously and surface consequential conflicts.

## Suggested new-session prompt

> Read AGENTS.md and docs/design/v1-implementation-handoff.md, then fetch christianalares/patchbay#1 and #2 with their comments. Resolve D1 within the accepted stack and record the contract/evidence. Once #2 is closed, use $implement for #10 with $tdd at the agreed seams and $code-review against the starting commit. Respect live blockers and preserve the separate real-world acceptance checks.

## Published issue index

D/T/H are stable planning IDs. The table is a publication snapshot; live GitHub parent/blocker state is canonical as work progresses.

| Planning ID | GitHub issue | Title | Native blockers at publication |
| --- | --- | --- | --- |
| D1 | [#2](https://github.com/christianalares/patchbay/issues/2) | Settle the installation and durability contract | None |
| D2 | [#3](https://github.com/christianalares/patchbay/issues/3) | Settle owner access and remote management | [#2](https://github.com/christianalares/patchbay/issues/2) |
| D3 | [#4](https://github.com/christianalares/patchbay/issues/4) | Settle consumer OAuth and enrollment | [#2](https://github.com/christianalares/patchbay/issues/2) |
| D4 | [#5](https://github.com/christianalares/patchbay/issues/5) | Settle tool identity, permissions, and call behavior | None |
| D5 | [#6](https://github.com/christianalares/patchbay/issues/6) | Settle supported upstream connection profiles | [#2](https://github.com/christianalares/patchbay/issues/2) |
| D6 | [#7](https://github.com/christianalares/patchbay/issues/7) | Settle catalog data and update trust | None |
| D7 | [#8](https://github.com/christianalares/patchbay/issues/8) | Settle backup and restore security | [#3](https://github.com/christianalares/patchbay/issues/3), [#4](https://github.com/christianalares/patchbay/issues/4) |
| D8 | [#9](https://github.com/christianalares/patchbay/issues/9) | Choose the required provider routes and prerequisites | [#6](https://github.com/christianalares/patchbay/issues/6) |
| T1 | [#10](https://github.com/christianalares/patchbay/issues/10) | Start and inspect one Patchbay installation | [#2](https://github.com/christianalares/patchbay/issues/2) |
| T2 | [#11](https://github.com/christianalares/patchbay/issues/11) | Create the owner and protect administration | [#10](https://github.com/christianalares/patchbay/issues/10), [#3](https://github.com/christianalares/patchbay/issues/3) |
| T3 | [#12](https://github.com/christianalares/patchbay/issues/12) | Recover administrator access locally | [#11](https://github.com/christianalares/patchbay/issues/11) |
| T4 | [#13](https://github.com/christianalares/patchbay/issues/13) | Manage a named remote MCP Connection | [#11](https://github.com/christianalares/patchbay/issues/11), [#6](https://github.com/christianalares/patchbay/issues/6) |
| T5 | [#14](https://github.com/christianalares/patchbay/issues/14) | Manage Access Groups and Connection grants | [#13](https://github.com/christianalares/patchbay/issues/13) |
| T6 | [#15](https://github.com/christianalares/patchbay/issues/15) | Enroll independent OAuth clients into a group | [#14](https://github.com/christianalares/patchbay/issues/14), [#4](https://github.com/christianalares/patchbay/issues/4) |
| T7 | [#16](https://github.com/christianalares/patchbay/issues/16) | Discover and invoke permitted tools through MCP | [#15](https://github.com/christianalares/patchbay/issues/15), [#5](https://github.com/christianalares/patchbay/issues/5) |
| T8 | [#17](https://github.com/christianalares/patchbay/issues/17) | Apply live per-tool policies | [#16](https://github.com/christianalares/patchbay/issues/16) |
| T9 | [#18](https://github.com/christianalares/patchbay/issues/18) | Revoke one Client Authorization | [#16](https://github.com/christianalares/patchbay/issues/16) |
| T10 | [#19](https://github.com/christianalares/patchbay/issues/19) | Reset an Access Group's access | [#16](https://github.com/christianalares/patchbay/issues/16) |
| T11 | [#20](https://github.com/christianalares/patchbay/issues/20) | Inspect metadata-only Activity with retention | [#16](https://github.com/christianalares/patchbay/issues/16) |
| T12 | [#21](https://github.com/christianalares/patchbay/issues/21) | Use the CLI as a consumer and continue unattended | [#16](https://github.com/christianalares/patchbay/issues/16) |
| T13 | [#22](https://github.com/christianalares/patchbay/issues/22) | Administer an instance with a remote CLI | [#13](https://github.com/christianalares/patchbay/issues/13) |
| T14 | [#23](https://github.com/christianalares/patchbay/issues/23) | Connect an OpenAPI-described service | [#16](https://github.com/christianalares/patchbay/issues/16) |
| T15 | [#24](https://github.com/christianalares/patchbay/issues/24) | Authorize and maintain an upstream OAuth Connection | [#13](https://github.com/christianalares/patchbay/issues/13) |
| T16 | [#25](https://github.com/christianalares/patchbay/issues/25) | Guide OAuth app setup and copy an agent prompt | [#24](https://github.com/christianalares/patchbay/issues/24), [#7](https://github.com/christianalares/patchbay/issues/7) |
| T17 | [#26](https://github.com/christianalares/patchbay/issues/26) | Discover catalog providers with offline availability | [#13](https://github.com/christianalares/patchbay/issues/13), [#7](https://github.com/christianalares/patchbay/issues/7) |
| T18 | [#27](https://github.com/christianalares/patchbay/issues/27) | Review and apply provider setup updates | [#26](https://github.com/christianalares/patchbay/issues/26) |
| T19 | [#28](https://github.com/christianalares/patchbay/issues/28) | Add the Notion connection journey | [#16](https://github.com/christianalares/patchbay/issues/16), [#25](https://github.com/christianalares/patchbay/issues/25), [#26](https://github.com/christianalares/patchbay/issues/26), [#9](https://github.com/christianalares/patchbay/issues/9) |
| T20 | [#29](https://github.com/christianalares/patchbay/issues/29) | Add the Gmail connection journey | [#16](https://github.com/christianalares/patchbay/issues/16), [#25](https://github.com/christianalares/patchbay/issues/25), [#26](https://github.com/christianalares/patchbay/issues/26), [#9](https://github.com/christianalares/patchbay/issues/9) |
| T21 | [#30](https://github.com/christianalares/patchbay/issues/30) | Add the Calendar connection journey | [#16](https://github.com/christianalares/patchbay/issues/16), [#25](https://github.com/christianalares/patchbay/issues/25), [#26](https://github.com/christianalares/patchbay/issues/26), [#9](https://github.com/christianalares/patchbay/issues/9) |
| T22 | [#31](https://github.com/christianalares/patchbay/issues/31) | Export an encrypted installation backup | [#18](https://github.com/christianalares/patchbay/issues/18), [#19](https://github.com/christianalares/patchbay/issues/19), [#24](https://github.com/christianalares/patchbay/issues/24), [#8](https://github.com/christianalares/patchbay/issues/8) |
| T23 | [#32](https://github.com/christianalares/patchbay/issues/32) | Restore and migrate an installation safely | [#31](https://github.com/christianalares/patchbay/issues/31) |
| T24 | [#33](https://github.com/christianalares/patchbay/issues/33) | Operate the macOS background service | [#10](https://github.com/christianalares/patchbay/issues/10) |
| T25 | [#34](https://github.com/christianalares/patchbay/issues/34) | Run a durable Docker installation | [#13](https://github.com/christianalares/patchbay/issues/13) |
| T26 | [#35](https://github.com/christianalares/patchbay/issues/35) | Offer and verify a Railway template | [#34](https://github.com/christianalares/patchbay/issues/34) |
| H1 | [#36](https://github.com/christianalares/patchbay/issues/36) | Verify the real bank-statements and memories MCPs | [#16](https://github.com/christianalares/patchbay/issues/16) |
| H2 | [#37](https://github.com/christianalares/patchbay/issues/37) | Verify Notion Private and Notion Work | [#28](https://github.com/christianalares/patchbay/issues/28) |
| H3 | [#38](https://github.com/christianalares/patchbay/issues/38) | Verify Gmail and Calendar for the intended account | [#29](https://github.com/christianalares/patchbay/issues/29), [#30](https://github.com/christianalares/patchbay/issues/30) |
| H4 | [#39](https://github.com/christianalares/patchbay/issues/39) | Verify the client matrix and a real unattended consumer | [#17](https://github.com/christianalares/patchbay/issues/17), [#18](https://github.com/christianalares/patchbay/issues/18), [#19](https://github.com/christianalares/patchbay/issues/19), [#21](https://github.com/christianalares/patchbay/issues/21) |
| H5 | [#40](https://github.com/christianalares/patchbay/issues/40) | Accept the dashboard, CLI, and native lifecycle experience | [#12](https://github.com/christianalares/patchbay/issues/12), [#17](https://github.com/christianalares/patchbay/issues/17), [#20](https://github.com/christianalares/patchbay/issues/20), [#21](https://github.com/christianalares/patchbay/issues/21), [#22](https://github.com/christianalares/patchbay/issues/22), [#27](https://github.com/christianalares/patchbay/issues/27), [#32](https://github.com/christianalares/patchbay/issues/32), [#33](https://github.com/christianalares/patchbay/issues/33), [#28](https://github.com/christianalares/patchbay/issues/28), [#29](https://github.com/christianalares/patchbay/issues/29), [#30](https://github.com/christianalares/patchbay/issues/30) |

## Verified publication state

- 39 native children under spec #1: 8 decisions, 26 implementation slices, and 5 real-world/owner checks.
- 69 native blocking relationships and 110 unchecked acceptance criteria; titles, bodies, labels, and relationships read back from GitHub.
- All children and parent remain open; children are unassigned. No implementation slice is labelled ready-for-agent while its decision contracts are unresolved.
- All 20 spec stories are mapped in the breakdown. No cycles, missing blocker IDs, or redundant direct edges were found.
- Required Notion/Gmail/Calendar routes and custom-MCP authentication retain their conditional blockers. Real accounts, consent, client reachability, and cloud test/release destinations remain explicit prerequisites.
- No project board is configured. No application test commands exist yet; T1 establishes the runnable workspace and its verification commands.

Fixture checks, real provider/client checks, owner acceptance, and platform lifecycle checks must be recorded separately. Publishing the plan does not prove any of them passed.
