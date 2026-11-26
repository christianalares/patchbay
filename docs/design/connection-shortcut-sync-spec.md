# Connection Shortcut sync

**Status.** Owner-approved planning specification. The feature decisions come from the design interview. The test approach and remaining technical questions are identified below.

## Problem Statement

Consumers often know which Patchbay Connection they want, such as `notion.vitalplus`, but still have to tell the agent how to find and scope it. Handwritten skills make this faster, but they take work to create and maintain across clients. A Connection rename or Access Group change can leave shortcuts out of date.

The Owner wants a consumer who already uses Patchbay over MCP to be able to ask for a sync. The resulting shortcuts should fit their existing skill installation setup. Hosted updates should be discoverable using the MCP tools the client already knows.

## Solution

When a consumer asks an agent to sync Patchbay skills, the agent finds the sync operations under the built-in `Patchbay` Connection. Using the configured Patchbay URLs and local filesystem access, it installs a standard `SKILL.md` shortcut for each distinct external Connection in the authorized catalogs it can reach. Patchbay publishes the bundles. The client applies them to its local skill directories.

For example, `notion.vitalplus` becomes `pbc-notion-vitalplus`. Using that shortcut scopes the agent’s request to the same Connection. The agent remembers installation preferences in `~/.config/patchbay/settings.md`. The `skills` YAML frontmatter records exact paths, and the optional Markdown body holds user guidance. Consumers can install directly into a skills directory or keep canonical files in one directory and expose them to several harnesses through symlinks.

## User Stories

1. As a consumer, I want to ask my connected agent to sync Patchbay skills, so that I can install shortcuts using the MCP tools and filesystem access I already have.
2. As a consumer, I want a shortcut for a named Connection, so that my agent can target the right account without repeated routing instructions.
3. As a consumer, I want the next sync to reflect Connection and Access Group changes, so that my shortcuts follow the current grants through my configured endpoints.
4. As a consumer, I want one shortcut for a Connection shared by two Access Groups, so that the same Connection appears once and stays available when I remove just one of its group endpoints.
5. As a consumer, I want an endpoint that needs sign-in to retain its last known shortcuts during a partial sync, so that temporary access problems leave my local setup intact.
6. As a consumer, I want sync to remember my skill directory and any symlink directories, so that it fits the way I already install skills.
7. As a consumer, I want sync to preserve local edits and report conflicts, so that I can decide how to resolve them.
8. As an Owner, I want to see the built-in Patchbay Connection in the dashboard and have existing consumers discover its permitted operations through search, so that a hosted feature rollout does not depend on reloading the top-level MCP tool list.
9. As an Owner, I want create and rename to reject Connection labels that generate a duplicate shortcut name, so that each generated name targets a single Connection in my installation.

## Implementation Decisions

- **Built-in discovery.** Show a permanent, non-removable `Patchbay` Connection in the dashboard’s installed Connections. Its operations run in process and use the existing `patchbay.search`, `patchbay.describe`, and `patchbay.call` surface. An existing Client Authorization can discover sync on its group endpoint. Discover, describe, and call operations follow the existing identity, definition fingerprint, and live authorization rules. Catalog and bundle operation names leave room for other kinds of skills. `skills.list` and `skills.get` are examples of that naming.
- **Authoritative group catalog.** Resolve the Access Group from the verified Client Authorization. List granted external Connections, including Connections with zero currently allowed tools or an upstream credential awaiting reauthentication. The catalog uses Patchbay’s grants rather than the result of upstream tool discovery. Bundle retrieval checks the current grant again. Shortcut installation does not grant tool access, and Owner management retains separate authority.
- **Skill identity and names.** Generate portable `pbc-` names from Connection labels. Track a shortcut by its source installation and Connection UUID, independently of its name or bundle revision. Enforce installation-wide uniqueness on the derived name in the database and reject new or renamed Connections that would collide. Use the regular migration path. An unexpected legacy collision preserves existing labels and grants.
- **Client reconciliation.** Combine the configured endpoints’ catalogs and deduplicate by Connection identity. A successful catalog can establish that a group stopped granting a Connection. A verified local configuration can establish that an endpoint was removed. Remove unchanged managed copies and links when their last contribution disappears. Preserve the last known contribution of an unavailable endpoint and report a partial sync. When all catalog requests fail, report the failure and leave the local files alone. A missing callable tool or incomplete endpoint inventory cannot establish endpoint removal.
- **Local ownership and preferences.** One client setup owns reconciliation for each managed destination, and other harnesses may read the same installed shortcuts. The agent loads or creates a per-user Patchbay settings document on first sync, uses a known skill directory when the choice is clear, and saves any custom destination and symlink directories. A separate manifest records what sync installed and the last installed hashes. Skip identical files, preserve changed managed files as conflicts, and protect handwritten skills and unrelated links.
- **Shortcut invocation.** Resolve the Connection through current discovery and use the endpoint whose live group policy permits the requested tool. An explicit group selection stays in scope. Renaming a Connection changes the generated name on a later sync while retaining the Connection UUID and its grants.

## Testing Decisions

Verify public behavior and resulting local files through the fewest seams that can cover both sides of the workflow. Settle the concrete contracts and verification details in the decision gates before starting the affected slices.

1. **Running installation.** Reuse the public MCP and Owner journeys against a running Patchbay installation with temporary durable state and controlled upstreams. Use the existing consumer OAuth, public ingress, and management tests as prior art. Verify discovery through the existing top-level tools, group isolation for catalogs and bundle reads, revocation with an existing Client Authorization, and catalog visibility when a granted upstream needs reauthentication or has zero allowed tools. Through the existing Owner surface, verify visibility and protection of the built-in Connection, rejection of conflicting creates and renames, and retained Connection identity. Use the retained-installation upgrade and restore journeys for the uniqueness migration.
2. **Client sync with real catalog responses.** Exercise the sync workflow against the same running-installation seam with a temporary home, effective endpoint inventory, preferences, and skills directories. Verify initial install, no-op repeats, rename, verified endpoint removal, deduplication across groups, recovery after re-adding an endpoint, unavailable and unknown endpoint cases, optional symlinks, and preservation of local edits. Assert filesystem results and the reported outcome rather than internal planner calls.
3. **Real client acceptance.** Demonstrate prompted discovery, installation into a discoverable skills directory, and invocation of a generated shortcut in a filesystem-capable MCP harness. Demonstrate that a client with the existing top-level tool list can find the new operation by searching. Report compatibility based on the client capabilities actually exercised.

## Out of Scope

- Dashboard Skill Composer, authored skills, and their distribution policy.
- Live delivery through the MCP Skills extension. The portable bundle format leaves room for that later.
- Owner management over consumer MCP, including Connection and Access Group mutations.
- Automatic uninstall after removal of the final Patchbay endpoint, background sync, and shortcut-triggered cleanup.
- A legacy collision repair interface.

## Further Notes

- The [client sync contract](connection-shortcut-client-contract.md) records effective endpoint inventory evidence, first-run settings and safe local reconciliation for [#57](https://github.com/christianalares/patchbay/issues/57).
- The [server contract](connection-shortcut-server-contract.md) records the built-in Connection’s representation, discovery and authorization, operation schemas and name migration for [#56](https://github.com/christianalares/patchbay/issues/56).
- **Planning scope.** This is a follow-on `spec` for the Connection Shortcut release. Patchbay’s original v1 planning issue [#1](https://github.com/christianalares/patchbay/issues/1) is closed and remains the historical record.
