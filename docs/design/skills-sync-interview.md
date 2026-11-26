# Patchbay skills sync design interview

Started November 25, 2026.

## Starting direction

The Owner wants to ask an agent to sync Patchbay skills on a machine that already connects to the consumer MCP endpoint. The agent should be able to install standard local skill bundles using its filesystem tools. The workflow should work without a Patchbay CLI or a hand-installed sync skill on that machine.

The feature is harness-agnostic. Patchbay exposes the same MCP tool and standard skill bundles to every compatible client. The sync uses the capabilities available on the client to discover configured endpoints and install local files.

Connection shortcuts give consumers a native skill entry for targeting a named Connection. Authored skills would let the Owner keep reusable workflows in Patchbay and distribute them through the same sync. The agreed delivery direction is to start with ordinary MCP tools for local sync and design the bundles so the same catalog can later serve the MCP Skills extension. [Executor and client support research](executor-mcp-skills-research.md)

## Round 1

1. **Accepted.** The first release syncs Connection Shortcuts. Authoring and publishing general-purpose skills is a later slice.
2. **Initial question.** Decide how Patchbay-owned sync operations are discovered. The glossary originally defined Connections as links to external services. Direct Patchbay-owned tools would extend the top-level tool list. A permanent built-in Patchbay entry would keep the list fixed and add another source of tools behind it. [Consumer tool contract](tool-policy-contract.md#public-discovery-and-direct-invocation)
3. **Accepted.** Each sync sees the Connections in the calling Client Authorization's Access Group. The group inventory must remain authoritative through upstream reauthentication. Ordinary tool search can omit Connections that need reauthentication. [Live Access Group policy](../adr/0002-access-group-permissions-apply-live.md) · [Search and dispatch contract](tool-policy-contract.md)

## Round 2

2. **Open.** A direct `patchbay.skills` tool would appear in the group's `tools/list`. A permanent Patchbay entry would appear in search results and reach the same sync service through `search`, `describe`, and `call`. Both use the existing MCP endpoint and its Client Authorization. A direct sync tool leaves future Patchbay operations free to use either discovery route.
4. **Accepted.** A Connection keeps its shortcut while the Access Group grants that Connection, even if its current tool policy allows zero tools.
5. **Superseded in Round 5.** The initial design bound a local sync destination to a single Access Group. A Client Authorization still follows one Access Group. [Group-bound MCP URLs](../adr/0014-group-bound-consumer-oauth.md)

## Round 3

2. **Superseded in Round 13.** The initial decision was to expose one direct `patchbay.skills` tool on the existing group endpoint.
6. **Resolved in Round 5.** The Owner expects replacing the Work MCP URL with Personal to replace Work's managed shortcuts. Re-adding Work restores its shortcuts on a later sync.

## Round 4

6. The previous proposal required an explicit replacement when syncing a different Access Group into the same destination. The Owner clarified that the desired shortcuts should follow the harness configuration.
7. Decide how to handle different Connections that would generate the same local skill name. A shared Connection has the same identity across Access Groups and can reuse an unchanged local copy.

The proposed sync compares revisions or hashes before fetching bundles. An unchanged entry can be kept without transferring or rewriting its files. A separate cache for removed bundles can be considered later if switching groups becomes a common workflow.

## Round 5

6. **Accepted.** The local destination mirrors the combined catalogs from the Patchbay MCP endpoints configured in the harness. Adding a group endpoint adds its unique shortcuts. Removing an endpoint drops its contribution, and adding it back restores its shortcuts on the next sync. Each endpoint still returns only its own Access Group's catalog.
7. **Accepted for shared Connections.** Deduplicate by Connection identity across group catalogs. Work can grant `notion.work` and `cloudflare.acme` while Personal grants `notion.work` and `cloudflare.personal`. Sync installs three shortcuts. Removing Work leaves the shared Notion shortcut and Personal's Cloudflare shortcut. Distinct Connections with colliding local skill names remain an open decision.
8. Decide how to handle a configured Patchbay endpoint whose catalog cannot be fetched, and how to handle pruning if the harness cannot report its complete configured endpoint list.

## Round 6

7. **Open for distinct Connections.** The Owner suggested Access Group name suffixes for collisions. A group name can be a readable disambiguator when the affected Connections are associated with different groups. The assignment also needs to handle Connections shared across groups, collisions within a group, and group renames.
8. **Accepted.** If a configured endpoint needs authentication, retain its last known contribution. Apply catalogs from reachable endpoints and report a partial sync when an endpoint remains unavailable. When none can provide a catalog because authentication failed, report the failure and leave the files alone. A verified endpoint removal drops that endpoint's contribution. [Consumer OAuth contract](consumer-oauth-contract.md#public-resources-discovery-and-registration)

## Round 7

7. **Accepted.** The database enforces one portable shortcut name per Connection within the installation. Create and rename reject labels that would produce a shortcut name already claimed by another Connection. Dotted labels remain available. The UUID continues to identify the Connection. [ADR 0028](../adr/0028-unique-connection-shortcut-names.md)

The current dashboard and database allow duplicate labels and keep them separate by Connection ID. The current consumer authorization exposed 17 distinct Connection names through tool search, with no collisions under the proposed shortcut naming convention in that view. That search does not establish uniqueness across the installation. [Current identity contract](tool-policy-contract.md#identity-and-definition-changes) · [Connection schema](../../packages/services/src/schema.ts#L85)

## Round 8

9. **Accepted.** Use a database migration to enforce shortcut name uniqueness. The Owner reports no existing Connection labels that would collide. The release has no dedicated legacy collision repair flow. An unexpected collision should leave existing names and grants intact. Restore runs current migrations against the staged installation before it becomes available. [Restore validation](../../packages/services/src/restore-validation.ts#L223)
10. **Accepted.** Each client setup has its own managed destination for reconciliation. A setup can still combine several Patchbay Access Group endpoints. Other clients may read the installed files from a shared directory or through symlinks.

## Round 9

11. **Open.** Decide where local installation preferences live. The Owner keeps the canonical files in `~/dev/ai-skills` and uses symlinks for discovery. Other clients may install directly into a skills directory. Patchbay supplies the catalog and portable skill files over MCP.
12. **Accepted.** Preserve managed copies that have local edits and report a conflict. The sync uses the last installed hash and recorded links to determine what it can update or remove.

## Round 10

11. The discovered sync tool’s instructions explain where to read local preferences and how to create them on first sync. A clear local default can be used when available, and the agent can ask once when a custom installation needs input. Each managed destination has its own sync manifest.

## Round 11

11. **Accepted.** The agent creates and reads `~/.config/patchbay/settings.md`. YAML frontmatter stores exact paths under `skills`, with an optional Markdown body for user guidance. The default `~/.patchbay` path holds server installation data, and restore requires an absent destination. Keep the client preferences in a separate directory. [Server data path](../../packages/services/src/server-configuration.ts#L72) · [Restore contract](backup-restore-contract.md)

## Round 12

13. **Accepted.** A shared shortcut can use an endpoint that permits the requested operation when the user leaves the group unspecified. A user-selected group remains the scope for the request. Each call follows the selected Client Authorization's live policy. [Live Access Group policy](../adr/0002-access-group-permissions-apply-live.md)
14. **Accepted.** Cleanup after removing the final Patchbay endpoint is outside the first release. Existing local files and links remain until the user removes them or a later sync reconciles them. A generated shortcut has no automatic cleanup behavior. Removing one of several endpoints remains part of normal sync through a remaining endpoint.

## Round 13

2. **Accepted.** Skill sync is discoverable under the permanent, non-removable `Patchbay` Connection shown in the dashboard’s installed Connections. Existing consumers find permitted new first-party operations through `patchbay.search`, then describe and call them through the current tools. This lets hosted releases add discoverable capabilities without relying on the harness to reload its top-level tool list. The calling Access Group scopes the shortcut catalog, and Owner management retains separate authority. [ADR 0027](../adr/0027-discover-first-party-tools-through-patchbay-connection.md) · [Executor research](executor-mcp-skills-research.md#first-party-tools-and-hosted-updates)

## First release summary

- Expose harness-agnostic skill sync through the built-in Patchbay Connection using the existing search, describe, and call tools. The sync catalog includes the external Connections granted to the calling Client Authorization’s Access Group. [Built-in Patchbay Connection decision](../adr/0027-discover-first-party-tools-through-patchbay-connection.md)
- Reconcile the union of configured group catalogs on the client and deduplicate by Connection identity. Preserve contributions from temporarily unavailable endpoints. Prune an endpoint's contribution when the client can verify its removal. An incomplete view of configured endpoints cannot establish an endpoint removal.
- Use local installation preferences and a manifest per managed destination. Create links only when configured, leave identical files alone, and preserve local edits as conflicts. The manifest determines which files and links the sync owns.
- Generate portable names from Connection labels and enforce uniqueness across the installation. The Connection UUID remains the identifier for routing and invocation. A shared shortcut selects an endpoint that grants the requested operation, subject to any group the user explicitly selects. [Shortcut name decision](../adr/0028-unique-connection-shortcut-names.md)
- Keep the first release focused on generated Connection Shortcuts. Use general skill catalog and bundle operation names within the built-in Patchbay Connection, such as `skills.list` and `skills.get`, so the same operations can cover more kinds of skills later. [Future authored skills](#future-authored-skills)

## Future authored skills

The Owner wants a Skill Composer in the dashboard as a central place to create and manage reusable skills. A skill authored there would have its own identity and could cover workflows across several Connections. The same sync could install authorized authored skills alongside Connection Shortcuts.

Generate Connection Shortcut names in the `pbc-` namespace. Keep skill identity separate from the local invocation name and the current bundle revision, so sync can reconcile both generated and authored skills. The naming policy for authored skills, including whether to offer a `pbs-` prefix, belongs to the future design of the composer.

Use portable `SKILL.md` bundles for the catalog. The first release delivers those bundles through the built-in Patchbay Connection for local sync. Later, the MCP Skills extension can expose the same authorized catalog for live use as support improves across harnesses. Authoring and editing belong to Owner management, with distribution policy to be designed when authored skills are introduced.
