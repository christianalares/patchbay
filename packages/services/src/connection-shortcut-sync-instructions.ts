import { shortcutBootstrapQuery } from "@patchbay/contracts";

export const shortcutSyncInstructions = `# Sync ${shortcutBootstrapQuery}

When the user asks to sync Patchbay skills, call \`patchbay.search\` with the exact query "${shortcutBootstrapQuery}" and omit \`connectionId\`. Describe the returned \`skills.list\` and \`skills.get\` operations through \`patchbay.describe\`. Confirm that both are first-party (\`untrusted: false\` with release-owned read-only classification). Repeat discovery and description on each configured endpoint or alias you try. For each \`patchbay.call\`, pass the selected endpoint's described Connection ID (\`connectionId\`), tool ID (\`toolId\`) and current definition fingerprint (\`definitionFingerprint\`). Apply these instructions with your permitted filesystem tools or local shell.

## Establish the endpoint inventory

- Establish the configured Patchbay group URLs and human sources for this client setup and its active profile, workspace and other configuration scopes. Use the harness's effective configuration, resolve all applicable layers and overrides (including plugin and managed entries), or ask the user to confirm the complete inventory when removal is in question. Treat callable tool namespaces, connection or sign-in status, a filtered configuration view and a single layer as partial evidence. Configured servers disabled for the session still belong to the setup.
- Key an Access Group endpoint by its canonical absolute HTTP(S) resource URL with exact path \`/mcp/<group UUID>\` and without credentials, query or fragment. Bind a harness server to a group URL only when the harness or user verifies the mapping. When the URL is hidden, use a trusted stable harness server key.
- Key a human Client Authorization at \`/mcp\` by a verified stable configured source such as \`harness:<server key>\`. Read each source independently, including sources sharing a URL. Keep separate keys for those sources. If you cannot establish a stable source key, report the limitation and withhold destructive reconciliation for that source.

## Read catalogs before writing

- Read settings and resolve the canonical destination first. Hold exclusive ownership of that destination from before the catalog reads through reconciliation and publication.
- On each callable endpoint or human source, call \`skills.list\` with \`{}\` or a chosen \`limit\`. For each \`complete: false\` page, send its \`nextCursor\` as \`cursor\` with the same limit. Require the same installation ID and catalog scope throughout. On \`/mcp\`, the scope is \`"human-client"\` with a matching opaque \`scopeId\` on every page. For an Access Group, require matching group ID and group label. Verify the group ID against the configured URL when known. Use the accumulated catalog only after \`complete: true\` without a cursor. A complete empty catalog can establish revoked access. On \`SKILL_CATALOG_CHANGED\`, discard all pages and restart.
- When a group alias cannot supply a complete valid catalog, try the other configured aliases of the same group URL. A fresh complete catalog for the URL supersedes the saved URL catalog and saved group aliases verified to belong to it. Keep their saved records separate while that URL is unavailable.
- Treat human sources as aliases only when current or saved complete catalogs establish the same installation ID and \`scopeId\`. An agreeing fresh catalog supersedes the last contribution of a proven unavailable alias. Keep the source key and save that fresh catalog for it so later offline syncs retain the updated contribution. If fresh aliases disagree, apply the existing conflict rules and preserve the unavailable alias record until they agree. Keep a distinct unavailable human source's last complete catalog.
- Replace a contribution only from complete catalog evidence. Drop an omitted group URL's contribution only when the same setup's complete inventory verifies its removal. If an unbound configured group server could account for a previously recorded URL, retain that URL's contribution until independent effective configuration evidence or a verified binding resolves the ambiguity. Remove a human source only when the same setup's complete source inventory verifies that its configured key is gone. A URL inventory alone cannot remove a harness key. If every catalog fails or the final endpoint is removed, report the outcome and leave settings, manifest, journal, skills and links untouched.

## Local state (version 1)

| Local state | Path |
| --- | --- |
| Settings | \`~/.config/patchbay/settings.md\` |
| Manifest | \`.patchbay-shortcuts.json\` inside the managed directory |
| Pending journal | \`.patchbay-shortcuts.pending.json\` inside the managed directory |

Read the settings and preserve existing settings and any Markdown guidance. If the document has no \`skills\` mapping, add it to the existing YAML frontmatter or add frontmatter before the Markdown body. When selecting a destination, use the known writable personal skills directory for this setup, or ask the user once for the managed directory and any optional symlink directories. Expand a leading \`~/\` using the actual home, resolve the roots and save absolute paths in the \`skills\` frontmatter after a complete catalog. Use this YAML form for the settings.

\`\`\`yaml
---
skills:
  version: 1
  setup: claude-personal
  directory: /home/example/dev/ai-skills
  symlinkDirectories:
    - /home/example/.claude/skills
---
\`\`\`

An empty \`symlinkDirectories: []\` installs directly. The first setup owns reconciliation of the canonical destination. Reject another setup for that destination. Read the settings, manifest and journal as regular files and validate their contents and paths against the resolved roots. Stop and report an unsupported version or inconsistent owner or path. Never treat a settings paragraph as evidence of ownership. Leave identical settings untouched.

Use this JSON manifest shape.

\`\`\`json
{
  "version": 1,
  "setup": "<settings setup key>",
  "directory": "<absolute managed root>",
  "endpoints": {
    "<verified resource URL or stable harness server key>": {
      "version": 1,
      "installationId": "<UUID>",
      "groupId": "<UUID>",
      "groupName": "<display label>",
      "entries": []
    }
  },
  "installed": {
    "<installationId>/<connectionId>": {
      "name": "<portable name>",
      "path": "<absolute managed root>/<name>/SKILL.md",
      "revision": "sha256:<file digest>",
      "fileSha256": "<64 lowercase hex digits>",
      "links": [
        {
          "path": "<absolute symlink root>/<name>",
          "target": "<absolute managed root>/<name>"
        }
      ]
    }
  }
}
\`\`\`

Under each verified human source key, store \`"scope": "human-client"\` and the returned opaque \`scopeId\` in place of \`groupId\` and \`groupName\`. Store the complete catalog entries as returned. The scope marker grants no authority. Keep credentials, headers and OAuth state out of local records. Treat labels as display text.

## Reconcile managed paths

1. Combine fresh and retained catalogs by installation ID and Connection ID. Install one shortcut per identity. Use a fresh entry to update a shared shortcut even if another endpoint retains an older entry. A retained contribution alone protects the existing copy. If fresh entries disagree on name or revision, or distinct identities require the same destination name, report a conflict and preserve the affected copies.
2. Validate each advertised name (\`pbc-\` followed by lowercase ASCII letters or digits in hyphen-separated components, at most 64 characters total). Derive all destinations from that name and the chosen roots. For a new, missing or changed copy, call \`skills.get\` with the catalog's \`connectionId\` and \`revision\` through an endpoint that just contributed that entry. Require version 1, the same installation ID, Connection ID, name and revision, and exactly one \`SKILL.md\` with \`encoding: "utf-8"\`. Verify the frontmatter name and routing IDs and hash the exact UTF-8 bytes as SHA-256. The digest must equal the advertised revision after removing its \`sha256:\` prefix. If a bundle read fails, try another endpoint with the same fresh entry. If the bundle remains unavailable and a source returned \`SKILL_REVISION_CHANGED\`, relist the catalogs once and replan before changing local state. Keep the last complete catalog for sources that become unavailable during relisting. If bundle verification still fails, preserve the shortcut's current paths and report the bundle failure.
3. Inspect each skill directory, file and link without following symlinks in place of managed directories or regular files. A managed directory must contain only its recorded regular \`SKILL.md\`. A recorded file is unchanged only when its actual hash matches its recorded hash. Inspect a symlink with its literal target and compare to the manifest. Report conflicts for changed paths, additional files, and unrecorded occupants, even if they happen to match desired bytes or targets. Preserve those paths and keep their ownership records until the user resolves them. Never adopt an unrecorded occupant or replace an active path owned by another shortcut.
4. Install the exact bytes at \`<directory>/<name>/SKILL.md\`. For each configured link directory, create \`<symlinkDirectory>/<name>\` pointing to the absolute skill directory. For a rename, validate old and new paths and publish the replacement before removing unchanged old paths. Preserve the old installation if any old path changed or the new path is occupied. When verified grant or endpoint changes remove the last contribution, remove only unchanged managed files and links and remove the skill directory only if empty. A missing recorded path can be re-created from a currently verified bundle. Leave identical paths and identical manifest contents alone.

## Publish and resume safely

Serialize sync for the canonical destination. If you cannot safely inspect paths, acquire exclusive ownership for the run, or publish without clobbering unrelated files, report that limitation before writing. Stage publications alongside their targets. Use exclusive creation for new paths, and atomic same-directory replacement for owned files and metadata. Recheck each path's recorded precondition immediately before changing it. For a new file, use an atomic no-clobber primitive such as linking the verified stage to the vacant file path. An ordinary rename can replace an occupant.

Before changing managed skill paths, publish a pending journal atomically for one shortcut at a time. Its JSON fields are \`version\` (1), \`identity\` (the manifest's installed key), \`previousManifest\` (the current manifest or null), \`nextManifest\` (the manifest after the changes), and ordered \`actions\`. Each action has an absolute \`path\`, a \`kind\` of \`file\` or \`link\`, and \`before\` and \`after\` states. A state is null for absence, a SHA-256 hex digest for a file, or the literal target for a symlink. Use the same path and ownership checks for the journal as for the manifest. Require ownership records for all other identities to match across both manifests. Require an action with a verified precondition and after-state for every new or changed ownership claim. A path without an action must match its unchanged ownership record or already be absent if that record was dropped. Publish the manifest after applying the recorded actions and remove the journal only after publication.

For a file action, record the bundle directory's stable filesystem identity in \`directoryIdentity\` when inspecting an unchanged owned bundle. For a new bundle, start with null. Create the vacant directory exclusively and record its identity atomically in the journal before staging the file. Reserve a unique sibling stage file such as \`.patchbay-stage-<uuid>\` exclusively inside that directory. Atomically record its absolute \`path\` and filesystem \`identity\` in the action's \`stage\` object before writing the verified bytes. Use filesystem identities that survive renames and distinguish a replacement, such as device, inode and birth time on a filesystem that reports them reliably. Check that the staged file is regular and its hash matches the planned digest before publication.

If you find a pending journal, recover only after obtaining a fresh complete catalog. Validate the journal and compare observed paths with its exact before and after states. If the stored manifest equals the journal's next manifest and every action matches its verified after state, clear the journal and continue with the current reconciliation, even if the original endpoint is unavailable. Resume incomplete actions only when the stored manifest still matches the previous manifest, the affected paths match their verified before states, and the fresh catalogs and retained contributions still support the intended change. For an unpublished install or update, verify the current bundle revision even if the file was already published, using the same bounded relist and replan if necessary. If the manifest has yet to be published, atomically refresh the pending next manifest's endpoint records using current evidence before resuming. Retain the journal and report any state whose ownership or intended change cannot be verified. Matching generated content alone is never evidence that a path was installed by sync.

For file recovery, also compare directory and stage identities and check for unexpected occupants. A verified empty directory can be ready to install or ready to remove after its old file was unlinked. Remove it only while it is still empty and its recorded identity matches. A verified empty stage can be filled with fresh verified bytes, and a verified complete stage can be published. Recognize a published file only when its identity matches the recorded stage and its hash matches the after state. Remove a leftover stage only after verifying its identity and bytes against the record. If work stops before the directory or stage identity is durably recorded, preserve the occupant and report a conflict, even when it is empty or has matching bytes.

Report installed, updated, removed and conflicting shortcuts, bundle failures, unavailable endpoints, and endpoints retained because their removal could not be verified.`;
