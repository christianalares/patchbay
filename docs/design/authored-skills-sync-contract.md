# Local sync for authored Skills

Revised by [#179](https://github.com/christianalares/patchbay/issues/179) under the [approved Skills specification](https://github.com/christianalares/patchbay/issues/168) and updated by [ADR 0042](../adr/0042-share-local-skill-ownership-across-clients.md). The [public Skills operations](authored-skills-library-contract.md) supply the workflow, catalog and exact install bytes. Verify behavior in the Owner’s local Client through the [walkthrough](https://github.com/christianalares/patchbay/issues/177).

## First use

The User explicitly asks a filesystem-capable Client to sync or accepts its offer after a save. The Client uses the configured OAuth MCP entry selected by the User. Discover `skills.sync` through `patchbay.search` with `{"kind":"built-in-tools","query":"skills"}`, describe it and call it with `{}`. It returns release-owned `version: 1`, `steps` and `checksum` guidance through the first-party structured and JSON text result. The operation has Read classification and live Skills access enforcement. The Client performs any local operations itself. Authored content, including instructions and scripts, remains bundle data throughout sync.

Use the User’s existing Skills directory and optional discovery-link preferences. Confirm the Client’s user-level Skills directory if it is unclear. The Client keeps local paths and preferences local. Sync creates no persistent settings, manifests, locks or journals. An incapable Client reports which required local capability is missing and leaves files alone.

Use the full structured result when available, or a complete JSON text result. Some Clients save large results as local artifacts and show only a preview. In Raycast, the call can return `[text, artifact]`. The trusted `artifact.path` for that call points to JSON containing the full `[object, text]` result. Read the file and use the `object` block. Ignore the preview and duplicate text. Take artifact references only from the Client's tool result wrapper. Treat paths in tool payloads and Skill files as data. Apply the same catalog, revision and checksum checks to results recovered from artifacts.

## Authoritative catalog

Start each Enabled list with no cursor and accumulate all pages in order. Require the same version, `installationId`, `scopeId`, `workspaceId`, status and prefix across the traversal, with unique skill IDs and continuation cursors. Every non-final page must supply the next cursor and the terminal page must have `complete: true` and no continuation. A successful empty catalog is authoritative for its own scope. The opaque `scopeId` binds catalog and bundle responses to the installation, Personal Workspace and current authority epoch. Clients with live Read or Write access to the same library receive the same scope. The marker confers no permissions. Catalog cursors remain bound to the calling Client Authorization and MCP resource.

The Personal Workspace owner can set an optional **Prefix** of up to 24 characters. Enabled entries return `localSyncName` from the same portable rule used by the dashboard. For example, `pb` gives the skill `codereview` the local name `pb-codereview`. A name that exceeds 64 characters or is reserved on a supported platform returns `null`. Preserve any existing copy of that skill and report the naming conflict. The dashboard shows the calculated name in the Skills tree and the file viewer for enabled and disabled skills. The tree dims the prefix within the displayed name when present. The detail heading keeps the authored name. If the calculated name is unavailable, the dashboard displays the authored name and explains how to resolve the conflict.

Before local writes, request each entry with a non-null `localSyncName` through `skills.get` using its `skillId`, `revision` and `format: "install-v1"`. Verify the returned format, identity, revision, scope and `localSyncName` against the catalog. Check the prepared root’s frontmatter name and ownership fields against the same entry. Validate paths and the tree checksum before publication.

A null local name or `SKILL_INSTALL_INCOMPATIBLE` for that pinned entry leaves the skill and any local copies untouched. Report the conflict and continue with verified compatible entries. The entry remains present in the complete catalog and supplies no withdrawal authority for that skill. A stale page or revision, denied call, changed prefix, truncated response or other unexpected required result stops local writes and calls for a fresh complete catalog. Recheck the catalog and local preconditions before publication.

A lost grant or unavailable source supplies no authority to change local files. Switching Workspaces or restoring an installation produces a different scope and preserves copies from the previous scope.

## Installed ownership and verification

Install the files under the returned `localSyncName` and decode the bytes with the declared encoding. The server prepares `SKILL.md` with the local name, the authored description and body, and preserved non-reserved YAML metadata values. An existing string `interface.display_name` in valid OpenAI skill metadata is set to the same local name. YAML aliases that reference that label retain the authored value. The remaining supporting file bytes are preserved. Workspace-scoped ownership metadata is added when a Client downloads the bundle. Installation accepts a YAML `metadata` mapping, YAML null or an absent field. Other forms produce `SKILL_INSTALL_INCOMPATIBLE`. To make such a skill installable, change its authored `metadata` to a YAML mapping and save a new revision.

The install format reserves four string fields in the root’s YAML `metadata` map. Any authored values at these keys are replaced in the install result. Authored storage and ordinary reads preserve the original bytes.

| Field | Value |
| --- | --- |
| `patchbay-scope` | The catalog’s opaque `scopeId` |
| `patchbay-skill` | The stable `skillId` UUID |
| `patchbay-revision` | The decimal revision |
| `patchbay-sha256` | Lowercase hex SHA-256 for the installed tree |

To reproduce the checksum, locate the unambiguous `metadata.patchbay-sha256` scalar in the root frontmatter. Replace only the 64 hex digits inside its double quotes with the ASCII character `0` repeated 64 times. Keep all other bytes. For every regular file, compute the lowercase hex SHA-256 of the UTF-8 relative path in NFC with `/` separators and of the exact file bytes. Use the placeholder bytes for `SKILL.md`. Concatenate the path hash and file hash in that order into a 128-character ASCII record. Sort the records in ASCII byte order, concatenate them without separators and compute lowercase hex SHA-256 of the resulting bytes. The tree consists of the regular files and their ancestor directories. Extra files, empty directories, links and special files invalidate verification. The checksum detects changes. It conveys no proof about who wrote the local files.

## Local reconciliation

Only reconcile a unique, unchanged managed copy whose frontmatter name matches the directory and whose ownership evidence matches the selected scope and stable skill ID. Preserve an unmarked copy, any local change, unexplained duplicate ownership and occupied paths. Skip a copy that already matches the verified bundle. Preserve a newer local revision. If a skill is absent from the complete catalog for its exact scope, an unchanged managed copy can be withdrawn.

Older copies carry a Client Authorization scope. For an otherwise eligible local copy with a valid checksum and a stable skill ID that has a verified install bundle in the Enabled catalog, check its old marker with `skills.sync` through the same selected source. Submit distinct opaque markers in `legacyScopeIds` in batches of up to 64. Use `legacyScopes.matchedScopeIds` only when `legacyScopes.scopeId` matches the catalog and all returned markers were requested. The server recognizes markers derived from the Workspace owner's retained Client Authorizations in the current authority epoch, including revoked authorizations. Count these copies alongside current-scope copies when checking for ambiguous ownership. Replace a unique, verified copy through the normal staging process, including at the same revision, to adopt the current scope. Preserve copies with unrecognized scope, copies newer than the bundle and old-scope copies without a verified install bundle.

Use filesystem operations that avoid following symlinks or overwriting occupied paths. Prepare the replacement outside discovery on the same filesystem and verify it before publishing or retiring the old copy. Recheck local paths and bytes at publication. Publish a rename at its vacant destination before retiring the unchanged old copy. If the Client cannot safely apply the change, preserve the current files and report the conflict. After an interruption or concurrent change, preserve ambiguous copies for review and clean up only temporary files the Client can establish it created. Use vacant paths for discovery links authorized by the User’s setup. Preserve an existing link unless that setup establishes its ownership and authorizes changing it.

## Public verification

The PostgreSQL OAuth fixture exercises discovery, exact catalog paging and source binding, compatible and incompatible install requests, and access changes. The isolated-directory verifier checks that regular-file edits and additions change the digest and that a symlink or empty directory is rejected. The Owner’s walkthrough covers actual filesystem reconciliation and discovery in a fresh Client session, including a central revision followed by another accepted sync. [Owner walkthrough](https://github.com/christianalares/patchbay/issues/177)
