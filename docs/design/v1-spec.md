# Patchbay v1

**Status: planning specification.** Synthesized from the accepted product interview, code-conventions mini-interview, glossary, and ADRs 0001–0011 on 2026-10-23. The user confirmed the workspace recommendation and requested continuation after receiving the draft. Proposed test seams and unresolved details remain explicit below. This specification describes v1 scope rather than an executable implementation issue.

## Problem Statement

An operator develops from a client computer while the work and integrations run continuously on a home server. Today, integration credentials and access are centralized through Executor, but its connection scoping and authorization experience do not match how the operator wants to share tools with colleagues, development clients, and automated systems.

The operator needs several independent connections to the same provider, such as Notion Private and Notion Work, and a simple way to grant selected connections and tools to different consumers. Consumers should connect their own MCP clients without repeated administrator involvement. The operator should be able to change or revoke access centrally while the server keeps running after the development client disconnects.

## Solution

Patchbay is a self-hosted MCP toolbox with a browser dashboard and a full management CLI. It stores named Connections in a shared installation catalog and uses Access Groups to control which connections and tools each consumer can use.

Each Access Group has a generated, reusable Enrollment Password. Its holder enters that password on Patchbay's browser authorization page during the normal MCP OAuth flow, authorizing each client separately. Client Authorizations are listed under their group and can be revoked independently. An administrator can change the group's connections and tool permissions without requiring clients to authorize again.

One server hosts the dashboard, management API, and MCP interface. The operator controls its network exposure, whether on localhost, a tailnet, or a public cloud host. Native operation, Docker packaging, and a Railway template use the same application and durable installation state.

## User Stories

1. As an installation owner, I want to run Patchbay on my home server or cloud host, so that integrations remain available when my development client disconnects.
2. As an installation owner, I want foreground serving and optional macOS background-service management, so that I can operate the server without keeping a terminal or SSH session open.
3. As an installation owner, I want a separate administrator login and local CLI recovery, so that consumer enrollment does not grant control over my installation.
4. As an installation owner, I want multiple named Connections per Provider, so that private, work, and resource-scoped accounts can be managed independently.
5. As an installation owner, I want to add generic remote HTTP MCP servers and OpenAPI-described services, so that custom services can work alongside catalog providers.
6. As an installation owner, I want guided provider authentication and OAuth application setup, so that I can configure required credentials and callbacks correctly.
7. As an installation owner, I want a Copy prompt to your agent helper and a CLI equivalent, so that my chosen agent can help with provider setup using non-secret instructions.
8. As an installation owner, I want Access Groups selecting shared Connections and tools, so that a colleague or bot receives the access intended for it.
9. As an installation owner, I want All tools, Selected tools, and Read-only modes per granted Connection, so that I can control how present and future tools become available.
10. As a consumer, I want to authorize multiple MCP clients using my group's Enrollment Password, so that the administrator only needs to share enrollment access once.
11. As a bot operator, I want one human-assisted authorization followed by unattended use, so that the bot can continue across restarts using its client-held OAuth credentials.
12. As an installation owner, I want group connection and permission changes to affect existing Client Authorizations, so that I can administer access without coordinating another login.
13. As an installation owner, I want to revoke one Client Authorization, so that I can disconnect one client while retaining other clients in the group.
14. As an installation owner, I want Reset access to rotate the Enrollment Password and invalidate the group's browser sessions and Client Authorizations, so that compromised enrollment access can be withdrawn.
15. As a consumer, I want compact, searchable tool discovery and direct invocation against permitted Connections, so that my client can use the right account without loading an entire large catalog into its context.
16. As an installation owner, I want dashboard operations to have CLI equivalents with helpful interactive guidance and structured output, so that I can administer Patchbay myself or through scripts and agents.
17. As an installation owner, I want connection and authorization failures to be actionable and failed form input preserved, so that I can recover without repeating configuration work.
18. As an installation owner, I want metadata-only activity history for 30 days, so that I can inspect tool usage without routinely retaining email contents, bank statements, or tool results.
19. As an installation owner, I want compatible Provider Catalog additions independently of application upgrades and a local cached catalog, so that provider coverage can grow while existing connections remain usable during catalog outages.
20. As an installation owner, I want encrypted installation export/import, so that I can recover or migrate configured connections, credentials, groups, and relevant authorization state.

## Implementation Decisions

The following decisions are accepted unless explicitly marked proposed.

1. **Installation and access model.** One operator administers each installation. Connections belong to a shared catalog, and a Connection can be granted to several Access Groups. An Access Group is an access policy rather than an isolated organization or a verified human identity. Each Client Authorization belongs to exactly one Access Group.

2. **Serving and deployment.** One deployable server contains the browser dashboard, Hono management endpoints, and MCP interface. Network binding, advertised origin, public HTTPS, and tailnet exposure are operator configuration. Patchbay has no required Tailscale dependency or private/public product tier. The CLI supports local operation and optional remote management; installing it on a consumer's machine is optional for ordinary MCP use.

3. **Shared backend boundary.** Start server functions call shared backend services directly in process. Hono and MCP adapt the same services. Services own business validation and permission enforcement; adapters establish verified request context and translate protocol results. Consumer group authority comes from verified authorization, never an untrusted group identifier supplied with a call. Administrative operations require owner authority.

4. **Persistence and process lifecycle.** Use SQLite through Drizzle with a durable installation data directory containing required database and key material. Support one active application instance per installation. Native serving, an optional macOS background service, a versioned Docker image with a Compose example, and a Railway template with persistent storage are the packaging direction. Native service management supports macOS only initially, behind a small platform-selected service-manager interface for future Linux support. Unsupported native service operations fail clearly without changing host configuration. Detailed image/runtime platform targets, the macOS service manager, and login/reboot behavior remain open.

5. **Consumer enrollment.** Consumers connect to Patchbay through OAuth rather than manually configured static Patchbay API keys. The standard browser authorization flow includes the group's generated reusable Enrollment Password. Share a non-secret MCP URL separately from this password. A consumer can authorize additional clients without another administrator approval; each receives a separately revocable Client Authorization. Enrollment authority does not establish a personal user identity.

6. **Credential boundaries and recovery.** Consumers retain their runtime OAuth credentials in their MCP clients. Upstream Connections may use OAuth, API keys, or other provider-required authentication, with credentials held on the Patchbay server. The administrator login is created during setup and has a local CLI recovery path. Reset access rotates group enrollment authority and invalidates existing group browser sessions and Client Authorizations. Exact storage, session, token, and recovery mechanisms remain open.

7. **Live permissions.** Dispatch checks current group policy independently of token refresh and client-side tool-list caching. All tools includes newly added tools; Selected tools includes only explicitly selected tools; Read-only includes tools established as read-only and excludes unknown tools until classified. Per-tool allow/block controls remain enforceable. Classification rules, policy precedence, changed tool definitions, and already-dispatched operations require concrete design.

8. **Invocation and confirmations.** Start with compact searchable discovery and direct tool invocation. Permitted calls execute without a Patchbay-owned interactive approval step. MCP clients control their own confirmations. OAuth, current group permissions, and tool-level restrictions remain enforced by Patchbay. Client compatibility must be demonstrated rather than assumed.

9. **Providers and catalog delivery.** Provider Definitions are versioned data distinct from configured authenticated Connections. Initially support remote HTTP MCP and OpenAPI-derived tools. Compatible new definitions become available through automatic catalog refresh and a local database cache. The operator applies definition changes affecting an existing Connection's endpoint or authentication setup. Adapter implementations remain application code; new runtime behavior may require an upgrade. Catalog definitions must not distribute arbitrary executable JavaScript.

10. **Provider setup assistance.** Use operator-owned OAuth application credentials where required and automatic registration where supported. Setup guidance and copied agent prompts contain the provider, current non-secret origin/callback configuration, scopes, prerequisites, remaining steps, supported CLI operations, and official documentation. Existing secrets, tokens, and Enrollment Passwords must not enter copied prompts. The helper generates instructions; it does not automatically message an agent or complete human consent.

11. **Management experience.** The dashboard is organized around Connections grouped by Provider, Access Groups with permissions/enrollment/clients, Activity, and Settings for owner/setup/catalog/hosting/backup. The CLI covers the same operations plus serving, recovery, and service control, with readable status, useful errors/help, guided interaction where appropriate, and structured non-interactive output. Exact command grammar and management API contracts are not yet selected.

12. **Dashboard and code conventions.** Use TanStack Start/Query/Form, React, Tailwind, shadcn with Base UI, and Mira as the starting preset. Application icons use a typed Lucide registry; forms are dedicated components; dialogs, sheets, and alerts use pushmodal registries. Containers own mutations and successful closing, and failures retain input. Use nested public/protected page layouts, registered query/mutation/server-function factories, shared validators, and derived input/output types. Follow the accepted braced control flow, logical spacing, named await results, explicit multiline returns, handled-error tryCatch convention, strict TypeScript, and Biome requirements. Exact versions, runtime/auth libraries, and final styling remain open.

13. **Activity and diagnostics.** Retain metadata for 30 days: time, group/client, connection/tool, outcome, and duration. Do not retain tool request bodies or results by default. Keep credentials and upstream sensitive content out of ordinary errors, setup prompts, and activity records. Any optional diagnostic payload capture is separate future design.

14. **Backup and migration.** Provide encrypted installation export/import through the CLI, covering configured Connections, required credentials/key material, Access Groups, and relevant authorization state. Restore guarantees must account for consistent snapshots, revoked or rotated credentials, software versions, and changes to the public origin. Moving an installation does not guarantee unchanged provider callback registration or uninterrupted client authorization.

15. **Workspace.** Use pnpm workspaces with Turborepo to coordinate builds, type checks, linting, and tests. Start with server and CLI applications, a shared backend-services library, and browser-safe contracts. Extract genuinely shared utility code such as tryCatch into a small library when required by real consumers. Keep server-only code out of browser-safe exports and keep application packages as entry points rather than libraries imported by each other. A single domain glossary remains appropriate across these package boundaries. This choice is accepted; exact package names and build/release wiring remain implementation design.

## Testing Decisions

The required real-world acceptance scenarios below are accepted. The automated test seams and failure-case coverage are proposed implementation design; confirm the concrete seams when selecting bounded work. This repository currently contains design documents and agent rules; it has no runtime, tests, or test harness to reuse. No implementation or verification success is claimed here.

### Proposed primary seam

Use a running Patchbay installation as the principal integration-test boundary, with a temporary durable data directory and controlled upstream HTTP services. Drive its public MCP and management interfaces and inspect observable responses and upstream calls. This covers service validation, authorization, adapters, persistence, provider behavior, and activity together without mocking each internal layer.

Drive the CLI and essential browser journeys against that same running installation. Add narrowly scoped lower-level tests only where important behavior is difficult to exercise through these interfaces. Test behavior and security outcomes, not folder layout, framework wiring, or formatting rules.

### Proposed automated coverage

- **Owner and consumer separation:** Setup/recovery paths establish owner authority; an Enrollment Password or ordinary Client Authorization cannot administer the installation. Invalid and revoked authorization fails before a provider call is dispatched.
- **Multiple connections and groups:** Two Connections for one Provider remain independently selectable. The same Connection can be shared with several groups. A consumer cannot reach an ungranted Connection by guessing its identifier or changing call arguments.
- **Live tool policy:** Existing authorizations gain or lose permission after an administrator changes the group. All tools, Selected tools, and Read-only behave as agreed when tools are added; unknown tools are excluded from Read-only. Denied calls never reach the upstream fixture. In-flight and changed-definition expectations follow the unresolved decisions below.
- **Enrollment and revocation:** One Enrollment Password authorizes several separate clients. Revoking one leaves other authorizations usable. Reset access prevents continued use of prior group sessions and authorizations and requires enrollment with the new password.
- **Persistence and unattended operation:** Server restart preserves installation state and intended authorization continuity. A controlled bot client can refresh/use its own valid credentials after restart. Expired or revoked upstream grants surface an actionable failure rather than a fabricated success.
- **Provider adapters and catalog:** MCP and OpenAPI tools use the intended Connection credentials and surface upstream failures safely. Compatible catalog additions appear without a runtime upgrade; outages use the local cache; existing connection setup changes await operator application. Invalid or incompatible catalog input is rejected safely, with concrete compatibility rules to be specified.
- **Dashboard and CLI parity:** The principal Connection, Access Group, revocation, and setup operations behave consistently. Failed form submission retains input. CLI output distinguishes failure from success and supports automation without exposing secrets.
- **Activity:** Calls record required metadata and outcomes, exclude bodies/results/secrets by default, and expire according to the 30-day retention policy.
- **Backup and restore:** Encrypted export/import recovers agreed state under the selected consistency/version rules, rejects an invalid decryption attempt, and reports credentials/origins requiring repair. A concrete rule for restoring revocation state is required before asserting that a restore cannot revive withdrawn access.
- **Packaging:** A packaged installation starts with persistent state and retains it through restart/replacement. macOS native lifecycle controls, Docker persistence, and the Railway template each receive verification appropriate to their environment. Unsupported native service platforms return an actionable failure without changing host configuration.

### Accepted end-to-end release scenarios

1. Connect the operator's custom bank-statements and memories MCP servers and invoke permitted tools through Patchbay.
2. Connect Notion Private and Notion Work independently, grant one to a restricted group, and verify both intended access and isolation.
3. Connect Gmail and Calendar for an intended Google account and verify actual tool use. Account eligibility, OAuth application requirements, and any necessary API fallback must be established; a catalog listing is not evidence of a working connection.
4. Complete real consumer authorization and tool use in Claude Code, Cursor, Raycast, and ChatGPT, documenting tested versions, network exposure, and any client/account requirements. A successful synthetic OAuth test does not establish real-client interoperability or cloud reachability.
5. Authorize an automated consumer once, restart it and the server, and demonstrate unattended continued use with valid client-held credentials.

Record automated results, actual provider/client checks, and owner acceptance separately. User-supplied service access and accounts are prerequisites for real verification, not credentials to include in this spec. GitHub, Linear, Vercel, Trigger.dev, Railway, and other catalog candidates express extensibility goals; they are not all verified launch integrations by implication.

## Out of Scope

- Hosted multi-customer operation, isolated tenant-owned catalogs, delegated administrators, and named consumer user accounts.
- Consumer dashboards and personally owned Connections, such as a colleague connecting their own Gmail.
- A native dashboard application; the browser is the management UI.
- Native background-service management on operating systems other than macOS.
- Patchbay-owned interactive tool-call approvals and permanent request/result payload logging.
- Arbitrary agent-authored code execution, a script sandbox, local stdio MCP process management, and generic GraphQL import, unless a required launch integration changes the agreed adapter scope.
- Fully automatic first-time machine authorization without an operator bootstrap.
- A hosted OAuth broker, executable third-party plugins, and a public provider store.
- Multi-replica shared database writes and installations relying exclusively on ephemeral storage.
- Guaranteed compatibility with every MCP client, every provider account, or every API description without verification.
- Performing deployments, catalog/template publication, or application implementation during specification publication.

## Further Notes

### Open product and technical questions

These questions retain unresolved details from the interview; suggested answers are not silently promoted to requirements.

1. **Release assembly:** With pnpm/Turborepo and the application/library boundaries agreed, decide how the CLI starts/manages the packaged server locally, how shared code is built and distributed, and which runtime and package versions are supported.
2. **OAuth interoperability and endpoint design:** Select proven authorization components and the precise supported flows, discovery/registration behavior, token/refresh/revocation rules, group browser sessions, and enrollment-password protection. Settle a shared versus group-specific non-secret MCP URL and prove client behavior when several groups or authorizations are used in one app. Per-group URLs must not become authorization by possession of the URL.
3. **Owner management and origin handling:** Define administrator credentials/sessions, local recovery authority, remote CLI authentication, bind/advertised-origin configuration, and reverse-proxy trust. Establish a supported reachability path for each real client, particularly cloud callers; a private tailnet URL alone is not a universal solution.
4. **Permission semantics:** Decide how Read-only classification is established and maintained, allow/block precedence, changed tool identities/schemas, and how revocation/removal affects requests already dispatched. Current policy must continue to govern subsequent dispatches regardless of those choices.
5. **Discovery and invocation contract:** Settle searchable discovery tools, stable connection/tool identifiers, same-provider naming collisions, result/error forwarding, tool-list refresh behavior, and timeout/cancellation semantics. Batching and resumable long-running execution have no accepted first-version contract.
6. **Provider catalog and import compatibility:** Define catalog format, provenance/trust checks, compatible runtime versions, refresh timing, update review UX, local custom definitions/overrides, and the supported MCP/OpenAPI feature subset. Select the concrete route for required Notion, Gmail, and Calendar integrations and verify actual upstream scopes and grant behavior.
7. **Durable secrets and database lifecycle:** Select the SQLite driver, migrations/startup behavior, credential/key protection and custody, and safe coordination between a running server and local CLI administration. Final data schemas and management API contracts follow these decisions.
8. **Backup security and continuity:** Define encryption/key recovery, a consistent export mechanism, format/version compatibility, revocation-state replay rules, restore validation, and same-origin versus changed-origin behavior. Decide when clients/providers must authorize again and make those limits visible in the recovery experience.
9. **UX completion:** Agree detailed create/connect/enroll/reset/restore flows, final Mira styling, provider-logo assets, CLI command grammar, and the distinction between client-supplied labels and verified identity. Accepted component and readability conventions stay in force.
10. **Distribution and release evidence:** Choose supported server runtime platforms/container architectures, macOS service lifecycle semantics, unsupported-platform CLI guidance, image/release versioning, and Railway template publication details. Native service management is macOS-only for v1; adding a Linux backend is deferred. Establish the required provider accounts/endpoints and who will perform owner acceptance checks.

### Publication and implementation status

Published on 2026-10-23 as [christianalares/patchbay#1](https://github.com/christianalares/patchbay/issues/1) under the `spec` planning label, preserving the proposed test seams and unresolved decisions. No project board is configured; board lookup with the current CLI credentials requires a missing `read:project` scope, so board membership could not be verified at publication. Implementation should follow separately approved, bounded work with explicit test expectations. Acceptance of this product direction does not establish that all technical questions are resolved.
