# Connection Shortcut client sync contract

Resolved for [#57](https://github.com/christianalares/patchbay/issues/57) within the [approved sync design](connection-shortcut-sync-spec.md). [#60](https://github.com/christianalares/patchbay/issues/60) implements the single-endpoint journey. [#61](https://github.com/christianalares/patchbay/issues/61) extends it to multiple endpoints. [#62](https://github.com/christianalares/patchbay/issues/62) retains real-client and Owner acceptance.

## Start from the existing MCP setup

The user can ask their agent to sync Patchbay skills. Through one configured Patchbay MCP server, the agent searches for `Patchbay skills`, describes `skills.list`, then follows the first-party sync instructions in the description. The agent calls list and get via the existing authorization and applies the results using its permitted filesystem tools. The operation description contains the durable entry instructions so an existing session can discover them. Using the workflow requires no Patchbay CLI or separately installed sync skill. Bundles contain ordinary skill instructions and get their local behavior from the host's existing skill loader. [Server contract](connection-shortcut-server-contract.md)

The harness must be able to reach a configured endpoint with consumer authority, read its tool results, and inspect and modify the user's chosen skill directory. Safe reconciliation needs regular-file and symlink inspection, exact byte hashing, exclusive creation and atomic same-directory replacement or removal. A harness can supply these through filesystem tools or an authorized local shell. For example, Claude Code documents remote HTTP MCP, OAuth and personal skills under `~/.claude/skills/<name>/SKILL.md`. Its MCP configuration views include offline servers and distinguish config and connection statuses. These sources establish capabilities, with the end-to-end journey still required in #62. [Claude Code MCP configuration](https://code.claude.com/docs/en/mcp#managing-your-servers) · [Claude Code skill locations](https://code.claude.com/docs/en/skills#choose-where-skills-load)

## Establish the endpoint inventory

An inventory belongs to one client setup and configuration scope, including profile or workspace if applicable. Its evidence can be the harness's effective configuration inspection for that setup, local configuration resolved with all applicable layers and overrides, or the user's explicit confirmation of the complete configured Patchbay URL set for that setup. Inspection must account for plugin and managed entries when they can affect the result. For example, Claude Code can hide servers blocked by enterprise policy from ordinary list and detail views. Use such a view as removal evidence only when its completeness for this setup is established. A list of callable tools, connection statuses, one configuration layer or a missing OAuth session is only partial evidence. [Claude Code scopes and precedence](https://code.claude.com/docs/en/mcp#mcp-installation-scopes)

Use the configured resource URL as the endpoint key. Parse an absolute HTTP(S) URL for Patchbay's group resource; use its canonical scheme/host/port and exact `/mcp/<group UUID>` path, without credentials, query or fragment. Collapse aliases with the same URL. Use a URL reported by the harness or verified by the user to bind a named tool server to its entry. For a callable Patchbay server whose URL the setup cannot expose, use an opaque stable harness server key when available. Promote such a key to a URL only when the harness or user verifies the mapping. The unbound key can contribute via successful catalogs but cannot be removed merely because a URL inventory omits it. When a stable key cannot be established, report that limitation and withhold destructive endpoint reconciliation for that source. Store inventory evidence locally without tokens, headers or OAuth state.

A successful complete catalog replaces that endpoint's last known contribution. A configured endpoint that times out, needs sign-in, lacks a callable operation or returns an incomplete catalog retains its previous contribution. An omitted endpoint loses its contribution only if the current setup's complete inventory establishes its removal. Such an inventory excludes only verified removals. A configured endpoint disabled for the current session still exists in the setup; retain its contribution. If no endpoint provides a complete catalog, leave settings, manifest, files and links as they were. Cleanup after removal of the final endpoint is outside this flow.

## Settings and ownership

Read `~/.config/patchbay/settings.md`. Use this version 1 YAML frontmatter shape when creating it. Preserve optional Markdown guidance and all other existing settings. Use a clear personal skill directory for a recognized setup when writable, or ask once about the intended directory and optional links when the choice is ambiguous. Expand a leading `~/` with the actual home, resolve the configured roots, and store the selected absolute paths. Create settings only after a complete catalog. The first run owns its canonical destination for the selected setup. Reject a sync using a different setup for a destination with an existing owner. Other setups can consume the files directly or through the configured symlinks.

```yaml
---
skills:
  version: 1
  setup: claude-personal
  directory: /home/example/dev/ai-skills
  symlinkDirectories:
    - /home/example/.claude/skills
---
```

Keep `.patchbay-shortcuts.json` in the managed directory. Version 1 records the canonical destination and setup key, last successful complete catalog entries per endpoint (endpoint key, installation/group IDs, observed group label, Connection UUIDs, names and revisions), and installed entries keyed by installation UUID plus Connection UUID. Each installed entry records the name/path, last installed revision and file SHA-256, and each installed link's absolute path and recorded target. Keep ownership records for changed copies and links until the user resolves them. Derive any new path from a validated bundle name and the chosen roots. Do not adopt unrecorded files or links as managed, even when their bytes or targets match, and do not infer authority from file names or a user guidance paragraph.

## Apply catalog and filesystem changes

1. Fetch catalogs before writing. A partial run applies complete catalogs and retains other contributions. Deduplicate by installation and Connection UUID. A fresh entry can update a shared shortcut even when another contribution is retained from an unavailable endpoint. If fresh catalogs disagree about the same identity, or distinct identities from different installations require the same directory name, report a conflict and preserve the copies for the affected identities. Verified removal of one endpoint removes only its contribution.
2. Compare revisions and the actual local file hash. For a changed or absent copy, fetch the advertised revision through a currently contributing endpoint when needed and verify its exact bytes against the digest. Validate name syntax, matching frontmatter, identity, and the sole file path `SKILL.md`. A failed bundle read or hash check leaves that shortcut's current files and links intact and is reported separately. Retry through a suitable endpoint or relist where the server reports a changed revision. Identical files and links skip writes. Existing paths that are unowned, contain extra files or were modified by the user are conflicts. Never follow a symlink in place of a bundle directory or file. Inspect actual links and targets without traversing them when deciding ownership.
3. Install under `<directory>/<name>/SKILL.md` and optionally link `<symlinkDirectory>/<name>` to the managed directory for that skill. For a rename, validate both paths and install the replacement before removing an unchanged old copy and links. If the old copy or its links changed or the new path is occupied, report a conflict and preserve the old copy. When the last contribution disappears, remove only the unchanged managed paths and empty bundle directory. Preserve changed paths and report which ones blocked removal. An unrecorded path or another identity's active path cannot be overwritten.
4. Serialize sync for a destination. Stage files next to their targets and use atomic publication. Before changing any managed path, atomically record the intended before and after states in a local pending journal under the managed root. Record exact file hashes/link targets, or absence, for each action and the next manifest contents. Compare the recorded precondition again immediately before acting. Publish the manifest atomically after the corresponding path changes and remove the journal only after manifest publication. Use the smallest recovery unit that keeps a renamed or removed bundle and its ownership reconcilable. After interruption, on a subsequent run with a complete catalog compare observed paths to both states: accept an already applied action, resume only if the new catalog still supports the desired state, and report anything else as a conflict. Keep journal evidence for partially applied work until ownership is resolved. Never claim a path merely because it looks like a Patchbay skill. Identical outcome and manifest data leave their timestamps unchanged.

Report installed, updated, removed and conflicting shortcuts, and which endpoints were unavailable or lacked removal evidence. A failed run identifies the endpoints it could not synchronize. A generated shortcut itself does not alter the filesystem.

## Invoke a generated shortcut

Read the saved endpoint contributions or corroborate the installation and group identities using current catalogs. Resolve only the generated shortcut's Connection UUID through `patchbay.search` with `connectionId`, then describe and call the permitted tool using its current fingerprint. Show labels for user orientation and route by UUID. When the user selects a group, restrict the action to that group, asking for clarification if its display label maps to multiple possibilities. With no specified group, use one of the current contributing endpoints that permits the action. Permission and pre-dispatch failures can return the agent to scoped search. After a call may have dispatched, report its outcome and avoid rerouting or retrying it automatically. The installed shortcut never confers tool access.

## Isolated-home verification examples

Use temporary `HOME`, a managed `dev/ai-skills` root and a `.claude/skills` link directory. Simulate two complete catalogs from one installation. Work grants Notion Work and Cloudflare Acme. Personal grants Notion Work and Cloudflare Personal.

| Input | Observable result |
| --- | --- |
| Fresh home, complete Work catalog | Settings and manifest exist, two regular `SKILL.md` files have the advertised bytes, and two links target them. With an empty link list the same bundles install directly without links. |
| Identical Work catalog | File, link and manifest timestamps stay unchanged. |
| Notion Work renamed to Notion Team, same UUID and new revision | Install `pbc-notion-team` and remove the unchanged `pbc-notion-work` paths. If interrupted after publishing the new file but before manifest publication, the next verified run recognizes the exact after-state from the journal and completes ownership. |
| Edit a managed `SKILL.md`, replace a managed link, or pre-create a handwritten skill at a target | Preserve edited bytes, replacement link and handwritten directory. Report each conflict. |
| Add the Personal endpoint | Install one shared Notion shortcut with two contributions and both distinct Cloudflare shortcuts. |
| Work needs sign-in while Personal succeeds, or inventory no longer shows Work but is incomplete | Keep Cloudflare Acme and the Work contribution to Notion. Apply verified Personal changes and report partial sync. |
| A complete setup inventory verifies Work removal while Personal succeeds | Remove unmodified Cloudflare Acme paths. Keep the shared Notion shortcut through Personal. Re-adding Work and successfully listing it restores Acme. |
| All catalogs fail, or the final endpoint has been removed | Leave every local file and link unchanged. |
| One endpoint denies a harmless operation and the other permits it | With unspecified group, resolve and call against the permitting endpoint. With the denying group explicitly selected, report that result without switching groups. |

The examples define the deterministic fixture journeys in #60 and #61. #62 exercises the same discovery, install, invocation and reconciliation with a real harness and records any reload or configuration limits observed there.
