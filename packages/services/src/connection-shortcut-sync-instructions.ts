import { shortcutBootstrapQuery } from "@patchbay/contracts";

export const shortcutSyncInstructions = `# Sync ${shortcutBootstrapQuery}

When the user asks to sync Patchbay skills, call \`patchbay.search\` with the exact query "${shortcutBootstrapQuery}" and omit \`connectionId\`. Describe the returned \`skills.list\` and \`skills.get\` operations through \`patchbay.describe\`. Confirm that both are first-party (\`untrusted: false\` with release-owned read-only classification). Use their Connection ID, tool ID and current definition fingerprint with \`patchbay.call\`. Apply these instructions with your permitted filesystem tools or local shell.

## Read the catalog before writing

- Use the user's configured Patchbay endpoint for this client setup (including its active configuration scope). Use its canonical absolute HTTP(S) resource URL with the exact \`/mcp/<group UUID>\` path and without credentials, query or fragment. Bind any harness server alias to that URL only when the harness or user verifies it. Collapse aliases for the same URL. If the URL is unavailable, a trusted stable harness server key can identify this source. If neither can be established, report the limitation and leave local state alone.
- This workflow reconciles one configured endpoint. If the setup has multiple Patchbay endpoints or the destination records another endpoint, preserve those contributions and report the scope limit. A hidden, disabled, unavailable or unauthenticated server is not evidence of removal. Do not clean up after the last configured endpoint disappears.
- Call \`skills.list\` with \`{}\` or a chosen \`limit\`. For each \`complete: false\` page, send its \`nextCursor\` as \`cursor\` with the same limit. Require matching installation ID, group ID and group label, and verify the group ID against the configured URL when known. Use the accumulated catalog only after \`complete: true\` without a cursor. A complete empty catalog can establish revoked grants. On \`SKILL_CATALOG_CHANGED\`, discard all pages and restart. If you cannot obtain a complete valid catalog, report the endpoint and failure and leave settings, manifest, journal, skills and links untouched.

## Local state (version 1)

| Local state | Path |
| --- | --- |
| Settings | \`~/.config/patchbay/settings.md\` |
| Manifest | \`.patchbay-shortcuts.json\` inside the managed directory |
| Pending journal | \`.patchbay-shortcuts.pending.json\` inside the managed directory |

Read the settings and preserve existing settings and any Markdown guidance. When selecting a destination, use the known writable personal skills directory for this setup, or ask the user once for the managed directory and any optional symlink directories. Expand a leading \`~/\` using the actual home, resolve the roots and save absolute paths in the \`skills\` frontmatter after a complete catalog. Use this YAML form for the settings.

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

Store the complete catalog entries as returned and replace only the successful endpoint's last catalog. Keep credentials, headers and OAuth state out of local records. Treat labels as display text. Match shortcuts by installation ID and Connection ID, even when their names change.

## Reconcile managed paths

1. Validate each advertised name (\`pbc-\` followed by lowercase ASCII letters or digits in hyphen-separated components, at most 64 characters total). Derive all destinations from that name and the chosen roots. For a new, missing or changed copy, call \`skills.get\` with the catalog's \`connectionId\` and \`revision\`. Require version 1, the same installation ID, Connection ID, name and revision, and exactly one \`SKILL.md\` with \`encoding: "utf-8"\`. Verify the frontmatter name and routing IDs and hash the exact UTF-8 bytes as SHA-256. The digest must equal the advertised revision after removing its \`sha256:\` prefix. A failed bundle fetch or validation preserves that shortcut's current paths and is reported separately. On \`SKILL_REVISION_CHANGED\`, relist before attempting that update.
2. Inspect each skill directory, file and link without following symlinks in place of managed directories or regular files. A managed directory must contain only its recorded regular \`SKILL.md\`. A recorded file is unchanged only when its actual hash matches its recorded hash. Inspect a symlink with its literal target and compare to the manifest. Report conflicts for changed paths, additional files, and unrecorded occupants, even if they happen to match desired bytes or targets. Preserve those paths and keep their ownership records until the user resolves them. Never adopt an unrecorded occupant or replace an active path owned by another shortcut.
3. Install the exact bytes at \`<directory>/<name>/SKILL.md\`. For each configured link directory, create \`<symlinkDirectory>/<name>\` pointing to the absolute skill directory. For a rename, validate old and new paths and publish the replacement before removing unchanged old paths. Preserve the old installation if any old path changed or the new path is occupied. After a confirmed grant removal, remove only unchanged managed files and links and remove the skill directory only if empty. A missing recorded path can be re-created from a currently verified bundle. Leave identical paths and identical manifest contents alone.

## Publish and resume safely

Serialize sync for the canonical destination. If you cannot safely inspect paths, acquire exclusive ownership for the run, or publish without clobbering unrelated files, report that limitation before writing. Stage publications alongside their targets. Use exclusive creation for new paths, and atomic same-directory replacement for owned files and metadata. Recheck each path's recorded precondition immediately before changing it. For a new file, use an atomic no-clobber primitive such as linking the verified stage to the vacant file path. An ordinary rename can replace an occupant.

Before changing managed skill paths, publish a pending journal atomically for one shortcut at a time. Its JSON fields are \`version\` (1), \`identity\` (the manifest's installed key), \`previousManifest\` (the current manifest or null), \`nextManifest\` (the manifest after the changes), and ordered \`actions\`. Each action has an absolute \`path\`, a \`kind\` of \`file\` or \`link\`, and \`before\` and \`after\` states. A state is null for absence, a SHA-256 hex digest for a file, or the literal target for a symlink. Use the same path and ownership checks for the journal as for the manifest. Publish the manifest after applying the recorded actions and remove the journal only after publication.

For a file action, record the bundle directory's stable filesystem identity in \`directoryIdentity\` when inspecting an unchanged owned bundle. For a new bundle, start with null. Create the vacant directory exclusively and record its identity atomically in the journal before staging the file. Reserve a unique sibling stage file such as \`.patchbay-stage-<uuid>\` exclusively inside that directory. Atomically record its absolute \`path\` and filesystem \`identity\` in the action's \`stage\` object before writing the verified bytes. Use filesystem identities that survive renames and distinguish a replacement, such as device, inode and birth time on a filesystem that reports them reliably. Check that the staged file is regular and its hash matches the planned digest before publication.

If you find a pending journal, recover only after obtaining a fresh complete catalog. Compare the observed paths with the journal's exact before and after states. Recognize an already applied action from its after state. Resume a pending action only from its before state and when the fresh catalog still supports the desired change. If the manifest was already published, verify the actions before clearing the journal. Retain the journal and report any state whose ownership or intended change cannot be verified. Matching generated content alone is never evidence that a path was installed by sync.

For file recovery, also compare directory and stage identities and check for unexpected occupants. A verified empty directory can be ready to install or ready to remove after its old file was unlinked. Remove it only while it is still empty and its recorded identity matches. A verified empty stage can be filled with fresh verified bytes, and a verified complete stage can be published. Recognize a published file only when its identity matches the recorded stage and its hash matches the after state. Remove a leftover stage only after verifying its identity and bytes against the record. If work stops before the directory or stage identity is durably recorded, preserve the occupant and report a conflict, even when it is empty or has matching bytes.

Report installed, updated, removed and conflicting shortcuts and any endpoint or bundle you could not synchronize.`;
