# Patchbay design interview

Started 2026-10-23. This is an interview record, not an approved specification or authorization to implement. Historical questions and recommendations are retained; the recorded outcomes establish accepted decisions, while unresolved questions remain open. Record accepted architectural trade-offs in `docs/adr/` when they are agreed; keep resolved terminology in the root `CONTEXT.md`.

## User-stated needs

- Run on the home computer (the server), accessed from the working computer (the client). Work and services continue when the client disconnects.
- Keep external-service connections on the server and expose them to MCP clients. Tailscale already supplies private access to the server.
- Support several named connections to each service, with different accounts or provider-selected resources: Notion Private, Notion Work, Railway Personal, Railway Kodiak, and similar.
- Configure Access Groups with access to selected connections. Examples are Admin, Railway VM, and Kodiak. The user replaced the original working term tenant with Access Group in round 1.
- Treat security as a core feature, with a smoother consent experience than Executor's scoped connections. The desired experience includes a code generated in the dashboard or CLI and entered during authorization.
- Target Claude Code, Cursor, Raycast, ChatGPT, and other MCP clients. Exact transport, authentication, and reachability support has not yet been verified for every client.
- Provide a browser dashboard and a raw CLI. The dashboard should be usable remotely; a native macOS app is not currently needed.
- Support an extensible connection catalog; examples include Notion, Gmail, Calendar, GitHub, Linear, Vercel, Trigger.dev, Railway, and custom MCP servers. First-release integrations are undecided.
- Take architectural inspiration from Executor and coding-convention inspiration from kodiak-platform and vitalplus.

## Source findings

### Executor

Inspected the current README and source at revision `4b9869fc41f793bf2f7369d3b28baadc1dd25031` on 2026-10-23. Architectural inspiration does not imply adopting its implementation or deployment model.

- The [README](https://github.com/UsefulSoftwareCo/executor/blob/4b9869fc41f793bf2f7369d3b28baadc1dd25031/README.md) describes integrations separately from their configured connections, multiple connections per integration, per-tool policies, a Bun/Turborepo workspace, and shared local runtimes used by CLI and desktop packaging. Integration types include MCP, OpenAPI, GraphQL, and Google Discovery.
- The [connection contract](https://github.com/UsefulSoftwareCo/executor/blob/4b9869fc41f793bf2f7369d3b28baadc1dd25031/packages/core/sdk/src/connection.ts) separates connection identity, integration, authentication template, credential backend reference, and granted OAuth scopes. This is evidence for separating a service definition from each configured connection; it does not prove all providers offer independent grants for repeated authorization.
- The [scoped executor](https://github.com/UsefulSoftwareCo/executor/blob/4b9869fc41f793bf2f7369d3b28baadc1dd25031/packages/core/api/src/server/scoped-executor.ts) binds a runtime to tenant and subject. Executor's tenant is an organization isolation partition owning its catalog; this must not silently determine the meaning of Patchbay's proposed tenant.
- The [MCP serving entry point](https://github.com/UsefulSoftwareCo/executor/blob/4b9869fc41f793bf2f7369d3b28baadc1dd25031/packages/hosts/mcp/src/index.ts) separates serving/authentication seams from its execute/resume tool factory. Patchbay's first version now defers agent-written code execution, following the delegated decision in round 1.

### Authorization and reachability

- The [MCP authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), resolved from `latest` during this research, defines OAuth-based authorization for protected HTTP MCP servers. Authentication support is optional across MCP implementations; universal compatibility cannot be assumed.
- [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628) defines a separate device authorization grant. Requiring this grant from every third-party MCP client is not an established interoperability solution.
- Proposed approach: keep the normal MCP OAuth browser flow and place an enrollment-code step inside Patchbay's authorization page. The code's authority, recipient identity, expiry, use count, and resulting authorization remain undecided. A URL or code must not silently become the whole security model.
- Provider authorization (Patchbay connecting to Notion, Google, etc.) is separate from consumer authorization (Claude, Cursor, etc. connecting to Patchbay). Independent consumer revocation and provider-grant behavior need separate treatment.
- [OpenAI's ChatGPT connection documentation](https://developers.openai.com/plugins/deploy/connect-chatgpt) specifies public HTTPS or Secure MCP Tunnel. A private Tailscale address alone does not establish reachability for a cloud caller.
- [Secure MCP Tunnel documentation](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) describes an outbound connection from a host with access to the private MCP server, organization/workspace associations, and separate OAuth reachability requirements. No account availability has been verified here.

### Existing coding preferences

Read `/Users/christian/dev/kodiak/kodiak-platform/AGENTS.md`, `/Users/christian/dev/vitalplus/vitalplus/AGENTS.md`, domain and data-access conventions, and representative manifests. These are references; their project-specific tracker, deployment, branding, and service layout are not Patchbay decisions.

- Shared direction: TypeScript, pnpm, React/TanStack Start and Query, Zod-derived contracts, Drizzle, Better Auth, Biome, typed icon registry, pushmodal overlays, nested route directories, validated environment boundaries, and explicit server-side permission checks.
- Readability: logical steps separated by blank lines, braced control flow, named asynchronous intermediate results, explicit returns for multiline arrow functions, and error-first `tryCatch` only where recovery or translation is needed.
- Data access: registered query/mutation/server-function factories, derived input/output types, preserved form input after failures, deliberate loading/error behavior, and independent reporting of automated checks and browser verification.
- Kodiak is the newer reference: Node 24, Base UI/shadcn, TanStack Form, and Hono service boundaries. Vitalplus includes older library choices and React Hook Form. Whether any particular boundary or database suits a home-server installation is still a design choice.
- Both prefer one root glossary and lazy `docs/adr/` creation. Accepted Patchbay architectural decisions are recorded in `docs/adr/`.

## Round 1: independent decisions

These were the questions asked before the user's round 1 reply. Outcomes are recorded separately below; the original recommendations do not supersede those outcomes.

1. **Tenant boundary:** Is a tenant a named access policy over a shared connection catalog, or an independent workspace owning its own connections? Recommend the shared catalog/access-policy interpretation, matching the examples. This unlocks terminology, connection ownership, membership, and delegation decisions.
2. **Network exposure:** Is a public, authenticated MCP/OAuth entry point acceptable while management remains private, or must all server access remain private? Recommend allowing the authenticated public entry point for broad client compatibility. Exact networking and private-tunnel alternatives depend on this answer.
3. **Permission granularity:** Is access to a connection sufficient, or must a tenant be able to allow reads while blocking writes or particular tools? Recommend connection grants plus enforceable per-tool allow/block policy; unknown tools should not be assumed read-only. Approval flows, defaults, and policy changes follow later.
4. **Execution model:** Is Executor-style agent-written code execution essential, or is discovering and invoking tools sufficient? Recommend starting with discovery and invocation unless code execution is an explicit requirement. This unlocks tool presentation, batching, sandboxing, and long-running execution questions.
5. **Integration onboarding:** Must arbitrary MCP servers/API definitions work immediately, or is a curated service catalog sufficient initially? Recommend generic MCP support plus a small curated provider set; agree the initial set and API import modes afterward. OAuth app provisioning and provider scope limitations need their own research.
6. **Product ownership:** Is this a single installation personally administered by Christian, an installable product for other operators, or a hosted multi-customer product? Recommend one personally operated installation serving Christian, colleagues, and machines. This unlocks operator roles, other people's connection management, packaging, and recovery expectations.

## Decisions that depend on round 1

- Humans, service accounts, client installations, and memberships; ownership and delegation; attribution and independent revocation. The Access Group name, shared-catalog boundary, and one-group-per-authorization rule are settled.
- Shared versus group-specific MCP URLs and actual multiple-authorization client support. Any URL choice still needs server-enforced authorization.
- Short-code enrollment authority, authenticated consent, expiry, reuse, headless CLI enrollment, and compatibility fallbacks.
- New upstream tools, token refresh, catalog caching, and in-flight operations. Administrator additions and removals of connections apply live without re-consent.
- Per-tool policies and approval UX, with provider capabilities and unknown tools considered explicitly.
- MCP transport/client compatibility, tool discovery and naming when several accounts expose the same tools, batching, execution durability, and any sandbox boundary.
- Initial provider set, generic integration formats, provider OAuth-app registration, credential types, scope isolation, refresh, reconnect, and removal behavior.
- Local runtime, persistence and key storage, startup after reboot, backup/restore, CLI management parity, browser journeys, and eventual deployment packaging.
- Bounded first-release scope and acceptance scenarios, followed by explicit confirmation of shared understanding before implementation planning.

## Round 1 outcomes

Accepted by the user on 2026-10-23:

1. **Access boundary and terminology:** Access Groups grant access to a shared connection catalog. Adopt Access Group instead of tenant. See [ADR 0001](../adr/0001-access-groups-share-connections.md).
2. **Hosting:** Patchbay is an ordinary server. The operator controls exposure through host deployment, Tailscale, or a public proxy. Patchbay must not impose a particular networking provider or bake private/public hosting tiers into its product model. Listen address, port, advertised OAuth origin, and lifecycle still need concrete design. The user did not request deployment or network changes.
3. **Permission granularity:** Support selected connections and per-tool allow/block controls, including a read-only preset where classification is established. Default behavior, changing tools, runtime approvals, and enforcement details remain open.
4. **Execution model:** The user delegated the decision to the agent and asked how Executor works. The agent chose compact tool discovery and direct invocation for the first version; arbitrary agent-authored script execution is deferred. This avoids loading the entire catalog into an MCP client without introducing a script sandbox yet. It does not settle MCP result passthrough, batching, or future code execution.
5. **Generic MCP:** Required, specifically including the user's custom bank-statement and memories MCP servers currently running in the cloud. Initial curated providers and generic OpenAPI/GraphQL import remain undecided.
6. **Administration:** The installer/operator administers their installation initially. Keep future delegated administration possible; there is no current requirement for hosted multi-customer operation. This does not yet decide whether colleagues have user accounts or only client authorizations.

## Follow-up research: Executor execution

- The [live MCP documentation](https://executor.sh/docs/mcp), checked on 2026-10-23, describes fixed-size discovery tools, direct `call` (including independent call batches), JavaScript `execute`, and `resume` for paused work. Code mode can join results and return a small subset before the model sees them. Its interpreter has a constrained interface, and the docs explicitly distinguish its cooperative limits from process isolation.
- The [execution package README](https://github.com/UsefulSoftwareCo/executor/blob/4b9869fc41f793bf2f7369d3b28baadc1dd25031/packages/core/execution/README.md) documents sandboxed JavaScript/TypeScript, an injected tool proxy, a pluggable runtime, QuickJS as an option, and pause/resume for input or approvals.
- The [MCP server configuration](https://github.com/UsefulSoftwareCo/executor/blob/4b9869fc41f793bf2f7369d3b28baadc1dd25031/packages/hosts/mcp/src/tool-server.ts) at the inspected revision describes code mode and a search/invoke alternative; the latter routes through the existing engine internally. Patchbay's proposed direct invocation does not need to reproduce that implementation choice.
- Executor's live docs use apps/accounts and a direct `call` tool, while the inspected source uses integrations/connections and a passthrough `invoke` surface. Treat these as version-specific evidence, not proof that the deployed website and inspected source have identical vocabulary or behavior.

## Round 2: proposed frontier

These were the questions asked in round 2. The outcomes below supersede the initial recommendations where they differ.

7. **Human identity:** Should colleagues have named Patchbay logins and Access Group membership, or should an enrollment code alone authorize a named client installation? Recommend named human identities and separately named machine/client authorizations for attribution and per-person removal. Enrollment-code authority and invitation UX depend on this choice.
8. **Authorization scope:** Should one client authorization belong to exactly one Access Group or combine several groups? Recommend one group per authorization, with separate grants when a client needs Work and Personal. URL shape and actual multiple-entry client support need verification after this decision.
9. **Permission changes:** Should existing authorizations automatically receive additions to their Access Group, or require renewed consent for expanded access? Recommend immediate enforcement of removals and re-consent for additions; new upstream tools do not silently widen grants. Decide the revocation boundary for already-dispatched work separately.
10. **Runtime approval:** Are allow/block rules enough initially, or should selected tools also pause for explicit approval before running? Recommend adding browser-based approval for selected tools, with the server verifying a signed-in authorized person's response. A model's assertion that the user approved must not count. Timeout, unattended clients, and upstream elicitation depend on this answer.
11. **First curated connections:** Which services must work in the first usable release, in addition to custom MCP? Recommend Notion and Google Gmail/Calendar initially, then GitHub, subject to provider OAuth feasibility. Connecting to an existing provider MCP may satisfy a need without a new native API connector; decide this per provider.
12. **CLI coverage:** Should the CLI both manage Patchbay and discover/invoke tools, locally and against a remote instance? Recommend both, reusing server authorization and operations. Exact login methods, remote profiles, secret input, and command names follow afterward.

## Round 2 outcomes

Recorded from the user's reply on 2026-10-23:

7. **Enrollment and identity remain open:** The user favors avoiding manually configured authorization headers and secrets in MCP configuration, and is considering OAuth-only access to Patchbay. They are weighing a unique enrollment code against a reusable generated password, with either shared Access Group access or per-client credentials. They lean toward a simple Access Group with ticked connections for the first version. Neither named human accounts nor the exact enrollment mechanism has been approved. The scope of OAuth-only (inbound versus provider authentication) needs clarification.
8. **Accepted:** One Access Group per Client Authorization. Multiple clients can be authorized against the same group.
9. **Accepted, overriding the round 2 recommendation:** Administrator additions and removals of connections apply to existing clients without re-authentication. The user considers live administration a feature. See [ADR 0002](../adr/0002-access-group-permissions-apply-live.md). New-tool defaults remain a separate question.
10. **Approval intent, mechanism open:** The user sees value in requiring approval for an action such as sending an email, and asks whether a conversational "sure, send it" would satisfy it. Do not treat the earlier recommendation for browser enforcement as user-approved UX; distinguish normal client confirmations from Patchbay-enforced approval.
11. **Accepted direction:** Make integration support easy to add/remove through structured code definitions, taking inspiration from Executor's catalog. A future store is an idea, not first-release implementation scope. Whether the user means connector definitions or saved connection instances, initial provider coverage, and native versus existing-MCP support need concrete resolution.
12. **Unanswered:** The user asks whether a client-installed CLI would list/call tools remotely and why it is useful. Explain that optional CLI use for shell scripts, debugging, and headless management does not require a second Patchbay server and is not needed for ordinary MCP app access.

### Captured future direction

The user explicitly asked to save the idea of user accounts, a dashboard, and personally owned connections such as Jonas's Gmail. Preserved verbatim in [the project inbox](../inbox/20261023T072129Z-84fa6eb8.md). This is a possible later direction, not approved first-version scope. Do not turn a name supplied during enrollment into a verified personal identity.

## Follow-up research: OAuth, clients, and catalog definitions

- The [MCP authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) requires OAuth access tokens in the `Authorization: Bearer` header on protected HTTP requests. The product goal can be avoiding manual static secret configuration; OAuth does not eliminate credentials or headers internally, and Patchbay cannot guarantee how an arbitrary third-party client stores its tokens.
- [Raycast's current MCP manual](https://manual.raycast.com/ai/model-context-protocol) documents HTTP OAuth, Dynamic Client Registration with PKCE, and encrypted token storage per server. [Claude Code's MCP documentation](https://code.claude.com/docs/en/mcp) documents browser-based HTTP OAuth, managed token storage, and refresh. These are documentation checks, not end-to-end Patchbay tests.
- [Cursor's MCP documentation](https://cursor.com/docs/mcp) documents OAuth for remote transports and elicitation support. Support for every targeted client's precise registration, multiple-server, and approval behavior still requires a compatibility matrix and eventual verification.
- The [MCP elicitation specification](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation) distinguishes form and URL interactions, leaves client UI choices open, and requires identity verification for out-of-band flows. It does not establish that a natural-language message reported by the model proves human approval. A browser approval URL must not itself be a pre-authenticated bearer credential; completion must be bound to the correct authenticated browser session.
- Executor's [MCP presets](https://github.com/UsefulSoftwareCo/executor/blob/4b9869fc41f793bf2f7369d3b28baadc1dd25031/packages/plugins/mcp/src/sdk/presets.ts) are typed, code-defined catalog entries containing identifiers, metadata, and endpoint/transport details. They include existing MCP endpoints such as Notion and Linear. This is a useful registry reference, not evidence that all provider authentication or API adapters are interchangeable or automatically portable.

## Round 3: proposed frontier

These were the questions asked in round 3. The outcomes below distinguish accepted requirements from proposals needing revision.

13. **Simple enrollment:** Use one Access Group with live connection/tool policy, and create a Client Authorization automatically for each OAuth login. Defer named user accounts; do not require manually creating passwords for Cursor/Raycast. Should new clients enroll with a fresh, short-lived, single-use code (recommended), or a reusable group enrollment password? A code is an enrollment credential, not a continuing client token; cancelling it stops future enrollment, while disabling a group or revoking its client authorizations stops existing access. If bot roles need different permissions, use separate Access Groups rather than assuming client labels create different policies.
14. **What approval guarantees:** Are the MCP client's normal confirmations sufficient, or must Patchbay enforce an approval even when that client is configured to auto-approve tools? Recommend that a centrally configured require-approval rule be enforced by Patchbay, with the exact action reviewed in a browser flow; native-client integration can be supported where its trust model is adequate. Browser-session authentication, the approving actor, and resume behavior depend on the enrollment decision and remain downstream.
15. **Code catalog versus configured instances:** Confirm that structured code definitions describe a service/connector once, while named authenticated Connections are created in the dashboard/CLI. Recommend this separation, a catalog of existing MCP presets, and custom service adapters only where needed. Arbitrary custom MCP endpoints should not require adding a code definition. A future store would distribute definitions; it must not silently grant Access Group permissions.
16. **CLI value and scope:** Confirm whether terminal tool discovery/invocation is useful for scripts and debugging, in addition to serving and administering Patchbay. Recommend both local and optional remote use through the same server operations; no client-side installation or second server is required for Cursor/Raycast access. All exact command examples are prospective, not implemented.
17. **OAuth boundary:** Should OAuth-only apply to consumers connecting to Patchbay, while upstream connections can still use API keys or other provider-required credentials stored on the server? Recommend yes, so OAuth-only consumer enrollment does not exclude custom MCPs or APIs that lack OAuth.

## Round 3 outcomes

Recorded from the user's reply on 2026-10-23:

13. **Accepted constraint, enrollment proposal needs revision:** After granting Anna access once, the administrator must not need to participate again for Cursor, Raycast, or other clients. Anna can authorize as many clients as she needs; list their separate Client Authorizations under the Access Group. Requiring a fresh administrator-issued single-use code for every app does not meet this need. Whether to use a reusable group enrollment credential or establish a recoverable browser identity/session remains undecided; do not assume a browser cookie alone solves enrollment from another device or after session expiry.
14. **Approval policy remains open:** The user is questioning whether Patchbay needs an interactive tool-call guard at all and may prefer leaving execution decisions to AI clients. This is not permission to remove server-side authentication, Access Group checks, or tool-level allow/block rules. The agent now recommends deferring Patchbay's own interactive approval workflow for the first version, but user confirmation is pending. Distinguish that workflow from a client's existing confirmation UI.
15. **Accepted semantic split; delivery mechanism open:** Reusable provider definitions are separate from saved authenticated Connections. The user wants to add providers without requiring users to upgrade installed Patchbay versions, and asks whether definitions should live in a database instead of being bundled in application code. Dynamic catalog storage/distribution is not yet an accepted architecture. Supporting a genuinely new adapter implementation may still require a software upgrade even when definitions are data.
16. **Accepted:** Include serving/administration plus tool discovery and invocation in the CLI, with local and optional remote operation against the same server. Client-side CLI installation remains optional for MCP app use.
17. **Accepted:** OAuth for consumers connecting to Patchbay; provider-required API keys or other upstream authentication remain supported with credentials on the server. See [ADR 0003](../adr/0003-oauth-for-mcp-consumers.md).

## Round 4: proposed frontier

These were the proposals asked in round 4. Outcomes below govern their current status.

18. **Self-service enrollment:** Recommend a generated, high-entropy, reusable enrollment password per Access Group, entered only into Patchbay's OAuth browser page. The administrator shares it once; Anna can authorize additional clients independently. Each client still receives a separate revocable OAuth grant, and an authenticated browser session can avoid repeated password entry. The MCP URL remains non-secret. This replaces the earlier one-use-code-per-app proposal. Password rotation, group disable, and revocation of existing client grants have distinct effects; their exact UI and rotation defaults remain downstream. An unrestricted, reusable short numeric code is not the proposed long-lived credential.
19. **Interactive approvals in the first version:** Recommend allow/block enforcement without Patchbay-owned approval queues or browser confirmations. Clients keep their own confirmation behavior; allowed tools can execute without an additional Patchbay approval. Record calls for diagnosis and attribution, with log contents/retention decided separately. The trade-off is that a mistaken or injected request can perform any allowed write. A later require-approval mode would be a separate feature, not an implicit guarantee of current client prompts.
20. **Provider definition distribution:** Recommend schema-validated, versioned provider definitions cached/stored in the local database and distributed through a separately updatable catalog. Adapter implementations remain application code. New providers that fit supported adapters need no application upgrade; new adapter capabilities can require one. A catalog refresh may reveal new provider entries automatically, while endpoint/auth/behavior changes to existing connections should require the operator to apply an update. Catalog data is not arbitrary downloaded JavaScript; availability must not depend on the catalog service being online. Confirm whether periodic contact with a catalog service is acceptable. Exact formats, release provenance, schema compatibility, update timing, local overrides, and deployment/database choice follow this decision.
21. **New tools on existing connections:** Recommend explicit modes: All tools includes tools added later; Selected tools includes only named selections; Read-only includes tools classified as read-only under a reviewed rule and does not silently assume unknown tools are safe. Newly discovered tools need no user OAuth re-consent, but must satisfy the Access Group's current mode. Tool identity/schema changes and the source of trusted classification need detailed design afterward.

### Research supporting the round 4 proposals

- The [MCP tools specification](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) permits model-controlled invocation and leaves UI choices to implementations, while recommending human control/confirmation capabilities. Patchbay is not required to invent a second approval system; omitting one must not be described as a guarantee that clients always obtain approval.
- The [MCP authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) leaves the authorization server's user interaction implementation outside its scope. A reusable enrollment credential can therefore be proposed as part of Patchbay's browser flow while preserving OAuth protocol behavior; client interoperability still needs testing.
- [OpenAPI](https://spec.openapis.org/oas/v3.2.1.html) describes HTTP APIs as data, and Executor's typed MCP preset catalog demonstrates endpoint/metadata definitions separated from transport logic. The proposed independently updated Patchbay catalog is an architectural inference from those separations, not an existing implementation or evidence that every provider can be added declaratively.

## Round 4 outcomes

Recorded from the user's reply on 2026-10-23:

18. **Accepted:** Generated, reusable Enrollment Password per Access Group, used in the OAuth browser page. Consumers can independently authorize multiple clients, each with its own authorization. Human accounts remain a possible later feature. The user explicitly notes consumers can be bots and asks who should retain credentials; bootstrap and custody need explanation rather than an assumption that every consumer is a person. See [ADR 0004](../adr/0004-reusable-access-group-enrollment.md).
19. **Still undecided:** The user requests an ELI5 explanation of interactive tool-call approvals. Do not treat the agent's repeated recommendation to defer approvals as agreement. Explain separately the always-enforced allow/block check and the optional human confirmation for an otherwise permitted action.
20. **Accepted:** Versioned, database-backed provider catalog distributed independently of application releases, automatic refresh/new entries, local cached availability, and operator application of changes to existing connection setup. New runtime/adapter behavior can require an upgrade. See [ADR 0005](../adr/0005-provider-catalog-updates-independent-of-runtime.md).
21. **Accepted:** All tools, Selected tools, and Read-only modes per connection in an Access Group, with new-tool behavior as proposed. Incorporated into [ADR 0002](../adr/0002-access-group-permissions-apply-live.md).

## Bot credentials and approval clarification

- Consumers may be people or bots. A bot using an OAuth-capable MCP client can be authorized by its operator once through the browser flow, then use the client-held OAuth credentials for unattended requests, subject to refresh, expiration, and revocation. Do not put the Enrollment Password into model prompts or treat it as a password-grant credential sent to the token endpoint.
- An enrollment-password holder needs it to authorize additional clients; ordinary calls use the particular client's OAuth credentials. Credential custody belongs to the consumer's client software/operator, not the language model. Exact storage/backup and retention requirements remain to be designed.
- Fully unattended initial authorization is different from unattended operation after a human-assisted setup. The [MCP OAuth Client Credentials extension](https://modelcontextprotocol.io/extensions/auth/oauth-client-credentials) supports machine-to-machine authorization with application credentials, but requires client support and must not be assumed to work in every MCP client. The user has not yet required this bootstrap mode.
- For the ELI5 example, an allowed email-send tool executes after the permission check when no Patchbay-specific approval is configured. With an additional Patchbay approval guard, the same permitted request waits for a human to confirm the exact email. A client may also have its own confirmation behavior; Patchbay cannot promise that every client prompts. Interactive approvals help stop unintended allowed actions but interrupt autonomous bots. No choice has been accepted yet.

## Clarification frontier asked

- **Q19 clarification:** After the concrete email example, decide whether the first version needs Patchbay-owned interactive approvals or leaves confirmations to clients while enforcing allow/block rules. Recommend the latter for the first version; keep the decision pending.
- **Q22 bot bootstrap:** Is a one-time human-assisted authorization per bot acceptable, followed by unattended operation, or must the bot's first authorization also be entirely automated? Recommend one-time setup initially. Machine-to-machine credential provisioning, supported clients, and token storage depend on the answer.
- Remaining design branches are still open in the earlier decision tree. This clarification turn does not establish completion or approve implementation.

## Clarification outcomes

Accepted by the user on 2026-10-23:

- **Q19 resolved:** Keep the first version simple: no Patchbay-owned interactive approval workflow. Continue to enforce OAuth, current Access Group permissions, and tool-level allow/block rules, with clients controlling their own confirmations. See [ADR 0006](../adr/0006-client-controlled-interactive-confirmations.md).
- **Q22 resolved:** One-time human-assisted authorization per bot is acceptable, followed by unattended use of client-held OAuth credentials. Fully automatic first-time machine authentication is not required initially. Incorporated into [ADR 0004](../adr/0004-reusable-access-group-enrollment.md).

## Round 5: proposed frontier

These were the questions asked in round 5. Outcomes below distinguish accepted requirements from details still needing design.

23. **Administrator access:** Recommend one administrator login created during setup, with local CLI recovery, and management access separate from Access Group enrollment. Consumer Enrollment Passwords must not grant dashboard administration. Named consumer accounts remain deferred. Exact credentials and recovery details follow agreement on this model.
24. **Persistence/setup:** Should a standard installation work without an external database service, or require PostgreSQL like the reference projects? Recommend SQLite through Drizzle for a single-instance server and persistent data directory initially. Cloud deployments would need persistent storage; multi-instance shared writes are outside that recommendation. This database choice requires agreement rather than silently copying or abandoning the reference stack.
25. **Server lifecycle:** Should the CLI support installing/managing a background service on macOS, alongside a normal foreground server command? Recommend both, so continuing operation does not depend on an SSH terminal staying connected. Keep exposure/networking operator-controlled. Exact service manager, reboot/login behavior, and Linux/container packaging remain downstream.
26. **Enrollment-password reset:** Should resetting a group's Enrollment Password also invalidate its existing browser sessions and Client Authorizations? Recommend yes for one clear reset-access operation: the new password is used to reconnect clients, while changing connections/tools continues to apply live without re-authentication. Individual-client revocation remains separately available. This rotation proposal is not accepted yet.
27. **Activity history:** Recommend bounded metadata history containing time, group/client, connection/tool, outcome, and duration, without storing request bodies or tool results by default. Email contents and bank-statement data should not silently become diagnostic logs. Propose 30-day retention, with explicit temporary diagnostics designed separately if needed.
28. **Provider OAuth app provisioning:** Some providers require operator-configured OAuth application credentials. Is guided bring-your-own OAuth app setup acceptable initially, or must Patchbay supply a hosted OAuth integration for these providers? Recommend operator-owned app credentials where required, reusing each provider app for the installation's multiple configured accounts; use upstream dynamic registration where available. A hosted OAuth broker would introduce a separate service/trust dependency and is not implicitly included in the accepted provider catalog.

### Source checks for round 5

- [Drizzle's SQLite guide](https://orm.drizzle.team/docs/sqlite/get-started-sqlite) documents SQLite driver support; [Better Auth's Drizzle adapter](https://better-auth.com/docs/adapters/drizzle) supports SQLite and PostgreSQL. These establish compatibility directions, not selection of a specific driver, auth plugin, or package version.
- [SQLite's deployment guidance](https://www.sqlite.org/whentouse.html) distinguishes local application storage from client/server database use. The recommendation is a single installation owning its local database, not shared database files across independent replicas.
- [Google Workspace's MCP setup guide](https://developers.google.com/workspace/guides/configure-mcp-servers), checked on 2026-10-23, lists remote Gmail and Calendar MCP endpoints but marks the feature Developer Preview and requires preview-program membership plus a Google Cloud project. Its setup includes OAuth consent/client configuration. Do not infer eligibility for the user's personal/work accounts or promise generally available zero-setup Google MCP connections.
- [Google's web-server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server) requires application credentials and registered redirect URIs. A provider catalog entry alone cannot supply or replace those credentials. Exact provider coverage and verified first-release scenarios remain downstream of the provisioning decision.

## Round 5 outcomes

Recorded from the user's reply on 2026-10-23:

23. **Accepted:** One owner login created during setup, separate from Access Group enrollment; recovery through the server CLI. Incorporated into [ADR 0003](../adr/0003-oauth-for-mcp-consumers.md).
24. **Accepted storage choice; packaging requested:** SQLite with a durable data directory. The user asks to support other operators hosting their own instances through a Railway template and Docker packaging. This is product/deployment design scope, not a request to deploy the current documentation-only workspace or publish a template now. See [ADR 0007](../adr/0007-sqlite-with-a-durable-data-directory.md).
25. **Accepted, with an explicit UX requirement:** Foreground server and optional macOS background-service management. The CLI must offer a good experience controlling all of Patchbay, not just a minimal start command. Dashboard operations need CLI equivalents, with useful help, interactive guidance, and non-interactive output for agents/scripts. Exact command names are still proposals.
26. **Accepted:** Reset access changes the group's Enrollment Password and invalidates existing browser sessions and Client Authorizations. Individual-client revocation remains available, and ordinary permission changes stay live. Incorporated into [ADR 0004](../adr/0004-reusable-access-group-enrollment.md).
27. **Accepted:** Metadata-only activity history, 30-day retention, no request bodies/results by default. Incorporated into [ADR 0006](../adr/0006-client-controlled-interactive-confirmations.md).
28. **Accepted, with an onboarding feature requested:** Guided operator-owned OAuth application setup where providers require it; automatic registration where supported. Add a Copy prompt to your agent helper for operators who want assistance with setup. The requested feature generates instructions for the user's chosen agent; it does not authorize automatically messaging another chat or performing provider-account setup during this interview.

## Hosting and agent-assisted setup findings

- [Docker volumes](https://docs.docker.com/engine/storage/volumes/) persist container data independently of the container lifecycle. The deployment design should mount the installation's complete durable state, including needed key material, rather than leave SQLite or credentials only in the container's writable layer.
- [Railway volumes](https://docs.railway.com/volumes) expose a configured persistent directory at runtime, including on container startup; they are not mounted during builds or pre-deploy commands. SQLite initialization/migrations involving that volume therefore belong in the runtime startup path, not a pre-deploy task that assumes the volume is present.
- [Railway's template documentation](https://docs.railway.com/templates/create) supports a Docker image or repository service source, public networking, a health check, service variables, and an attached volume. A template can package the same application/runtime rather than require a separate Railway implementation.
- Proposed packaging: a native CLI/server with optional macOS service installation, a versioned Docker image plus Compose example, and a Railway template using the image and persistent volume. Exact publication timing and container architectures remain open. The accepted SQLite model is one active application instance per installation with persistent local storage, not an assurance of compatibility with ephemeral filesystems or shared-file multi-replica operation.
- Agent setup prompts should be generated from the provider's versioned setup instructions and the installation's current non-secret configuration: provider, public origin/callback URI, requested scopes, prerequisites already configured, remaining steps, supported CLI operations, and official documentation. Do not include existing app secrets, tokens, or Enrollment Passwords in the copied prompt. The helper should also be printable from the CLI; provider consent/login can still require human participation.
- CLI UX direction: shared operations/permissions with the dashboard, interactive selection/wizards when appropriate, actionable errors/help, consistent local/remote targeting, structured output for automation, and readable service/connection status. Exact switches and command grammar are implementation design, not existing commands.

## Round 6: proposed frontier

These were the questions asked in round 6. Outcomes below record the user's agreements; the complete specification and first implementation issue are still unapproved.

29. **Backup/restore:** Should the first version include encrypted installation export/import through the CLI, so a home installation can be recovered or moved to a Docker/cloud host? Recommend yes, including configured connections, secret/key material, Access Groups, and relevant authorization state. Changing the public origin can still require client reconfiguration and provider callback updates; old backups may contain credentials that providers have since expired or rotated. Exact backup contents and restoration guarantees need verification.
30. **Initial adapter coverage:** Must the first release connect only to remote MCP servers, or also launch local stdio MCP processes and import non-MCP API descriptions such as OpenAPI/GraphQL? Recommend remote HTTP MCP plus OpenAPI for the first release; defer local stdio process management and generic GraphQL unless required by a launch provider. This recommendation is a scope proposal, not a claim that generic MCP was previously agreed to exclude stdio or that all providers are covered.
31. **First verified connection scenarios:** Which connections must be demonstrated working end to end before the first release is useful? Recommend the user's bank-statements and memories MCPs, two independently scoped Notion connections, Gmail/Calendar for a Google account, and representative consumer checks in Claude Code, Cursor, Raycast, and ChatGPT. Catalog breadth and actual verified integrations must be reported separately; Google account eligibility/API fallback and provider credentials require checks.
32. **Dashboard shape:** Recommend a focused administrator dashboard organized around Connections (grouped by provider, with create/connect flows), Access Groups (permissions, Enrollment Password/reset, connected clients), Activity, and Settings (owner/setup/catalog/hosting/backup). Keep consumer accounts and personal dashboards deferred. Confirm this structure or identify a reference/design preference before visual design work; implementation and a throwaway UI prototype are not yet approved.

## Round 6 outcomes

Accepted by the user on 2026-10-23:

29. **Backup and migration:** Include encrypted installation export/import. See [ADR 0008](../adr/0008-encrypted-installation-backups.md). The later [D7 contract](backup-restore-contract.md) and [ADR 0018](../adr/0018-restore-with-fresh-local-authority.md) settle recovery guarantees and revocation replay through fresh restore authority; #31/#32 retain implementation/verification.
30. **Initial adapter scope:** Remote HTTP MCP plus OpenAPI. Local process-based MCP and generic GraphQL can follow unless required by a launch integration. See [ADR 0009](../adr/0009-remote-mcp-and-openapi-initially.md).
31. **Verified acceptance scenarios:** The user's bank-statements and memories MCPs; independently selectable Notion Private and Notion Work; Gmail and Calendar; consumer authorization in Claude Code, Cursor, Raycast, and ChatGPT; and a bot continuing after restart without another login. Catalog entries alone are not evidence these scenarios work. Each requires actual verification, including provider account eligibility and upstream grant behavior.
32. **Dashboard information architecture:** Connections grouped by provider, Access Groups, Activity, and Settings. The user explicitly separates accepting this structure from choosing the implementation stack and wants to discuss components, icons, TanStack Start structure, and related conventions.

## Dashboard stack: conventions agreed

The user's request is preserved verbatim in [the project inbox](../inbox/20261023T084737Z-a12eaaf4.md). The user started a focused [code-conventions mini-interview](code-conventions-interview.md) on 2026-10-23 and accepted all six recommendations. The resulting repository rules are in [AGENTS.md](../../AGENTS.md) and its focused guides.

The relevant reference conventions were rechecked on 2026-10-23:

- Kodiak Brand-pal uses TanStack Start/Query/Form, Tailwind, Base UI/shadcn Mira preset `b1tM29wmY`, and pushmodal. Vitalplus has some older component/form choices, so their differences must not be silently blended.
- Both projects require a shared typed `<Icon name="..." />` registry with named Lucide imports rather than direct application icon imports.
- Overlays use separate modal, sheet, and alert registries; forms have dedicated components and reuse server-owned input schemas.
- TanStack routes use nested directories and pathless public/protected layouts. Query, mutation, server-function, input-validator, and derived-type registries keep data access consistent.
- Preserve the user's explicit readability and error-handling conventions; decide Patchbay's application/core/API boundaries deliberately rather than copying the reference projects' deployment topology.

Accepted: shadcn/Base UI with Tailwind and Mira as the starting preset; typed Lucide icons; dedicated TanStack Form components and pushmodal registries; nested Start routes and registered data contracts; the reference readability rules with strict TypeScript and Biome. Start, Hono, and MCP use shared backend services with authoritative validation and permission checks; Start calls them directly in process. See [ADR 0010](../adr/0010-shared-services-behind-transport-adapters.md).

The code-conventions mini-interview is complete. Exact package layout, selected versions and auth/runtime integration, concrete page flows, final visual design, and remaining recovery/interoperability details are downstream design work. The [v1 planning specification](v1-spec.md) synthesizes the accepted scope and keeps these open decisions visible; bounded implementation work requires its own approved scope and test expectations.

The planning specification was published on 2026-10-23 as [GitHub issue #1](https://github.com/christianalares/patchbay/issues/1), labelled `spec`. Proposed test seams and unresolved details remain explicit. Board membership could not be verified because the current CLI credentials lack `read:project` access.

## Native service scope clarification

On 2026-10-23, the user revisited Q25 after asking why the service was macOS-specific and how Linux and Executor handle unattended operation. The user confirmed: "lets keep only the macos service for now" and proposed selecting an implementation by operating system while accounting for future Linux support.

Accepted: keep macOS as the only native service-management backend in v1, with a small platform-selected boundary that can accommodate Linux later. The implementation rule is recorded in [the architecture guide](../agents/architecture.md#native-service-management); the [v1 specification](v1-spec.md#implementation-decisions) and [T24](v1-ticket-breakdown.md#implementation-slices) carry the scope and verification expectations. This clarification concerns planning in the documentation-only repository; it does not select a runtime, settle macOS login/reboot behavior, or establish an application scaffold.

## Workspace decision

After reviewing the v1 draft, the user asked about a monorepo and accepted the pnpm/Turborepo recommendation with "cool. please continue" on 2026-10-23. Use server and CLI applications with shared backend services and browser-safe contracts, extracting utility libraries when concrete consumers justify them. The server continues to host the dashboard, management API, and MCP interface together, and one root domain glossary remains appropriate. See [ADR 0011](../adr/0011-pnpm-workspaces-and-turborepo.md). Exact package names and CLI/server build/release assembly remain implementation design.

## Collaborative pilot transition

The collaborative pilot starts on a fresh installation while the existing home installation stays in service. The Owner is the only user of that installation, so the transition can use a one-off migration. At cutover, review which Connections to carry over and which Workspace should own each one. Reconnect clients whose authorizations need to be replaced.

## Collaborative invitations and roles

- In the collaborative model, a Shared Workspace grants tool access directly from each Connection to its members and Bots. The access matrix manages those same Connection Grants.
- The inviter selects the initial Workspace role and Connection Grants. The recipient signs in with a configured provider, creating a Patchbay account if needed, and accepts the invitation. Acceptance requires a verified email matching the invitation. Acceptance applies the role and grants directly.
- On acceptance, check the inviter's current authority and validate each grant on the invitation. Apply membership, role, and initial grants together. An invalid invitation must be reissued by an authorized inviter.
- Workspace Owners can appoint administrators and other owners. Workspace Admins can invite members and manage Connection Grants, including their own.

## Collaborative installation and Bot ownership

- The home pilot uses invite-only signup after installation setup. Public signup is an installation setting that defaults to off. The Installation Operator handles setup, backup, and recovery independently of Workspace roles.
- The first Installation Operator proves local setup access before linking GitHub for everyday sign-in.
- If the linked GitHub account is lost, private local recovery links a replacement account and revokes the previous installation authority. Workspace ownership and memberships remain intact.
- A User manages Bots in their Personal Workspace. Workspace Admins and Owners manage Bots in their Shared Workspace. Each Bot receives explicit Connection Grants in its Workspace. A Shared Workspace keeps its Bots when their creator leaves.
- Bot token creation offers preset expiration periods and an explicit **Never** option with a warning. Tokens can be rotated or revoked independently of the Bot and its grants.
- [ADR 0031](../adr/0031-pause-connections-backed-by-departing-members.md) sets the offboarding rule for shared Connections that depend on a member's provider identity.

## Collaborative pilot acceptance

The pilot is successful when the Installation Operator and one invited friend can each use a Personal Connection, use a Shared Workspace Connection with different grants, and run Grok with a limited Bot token. A change made in the dashboard takes effect on the existing MCP client's next discovery or tool call at the same URL.
