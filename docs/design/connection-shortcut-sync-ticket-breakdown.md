# Connection Shortcut sync ticket breakdown

**Status.** Owner-approved and published. Parent [Connection Shortcut sync #55](https://github.com/christianalares/patchbay/issues/55) remains open. All seven sub-issue links, labels, and six direct blocking relationships were verified on GitHub. The repository has no configured project board.

The two decision gates can start independently. The implementation slices follow only their direct blockers. The release acceptance check exercises a real client after the automated journeys are complete.

## D1 — Settle built-in shortcut discovery and naming

**GitHub issue.** [#56](https://github.com/christianalares/patchbay/issues/56) · `question`

### Parent

[#55](https://github.com/christianalares/patchbay/issues/55)

### What to build

Settle the public contract so an already-authorized consumer can find and fetch its Connection Shortcuts through the built-in Patchbay Connection. Give the Owner a predictable rule for which Connection labels can be saved.

### Acceptance criteria

- [ ] Record the built-in Connection’s lifecycle, storage representation, stable identifiers, operation schemas, and group authorization checks for discovery and retrieval.
- [ ] Settle how the built-in operations can be found through the existing MCP surface when unrelated upstream discovery fails. Record what a complete group catalog and a retryable failure look like to the client.
- [ ] Specify the portable name derivation, database uniqueness rule, and migration behavior. Keep Connection identity and grants intact through renames and unexpected legacy collisions.

### Verification

- Review concrete public MCP and Owner request examples. Cover an existing Client Authorization, a granted Connection with zero allowed tools, a denied bundle read, and two labels that derive the same name.

### Blocked by

- None.

## D2 — Settle portable client sync and endpoint discovery

**GitHub issue.** [#57](https://github.com/christianalares/patchbay/issues/57) · `question`

### Parent

[#55](https://github.com/christianalares/patchbay/issues/55)

### What to build

Settle how a filesystem-capable agent starts and applies sync using the existing MCP connection, including how it determines which local files it can safely change.

### Acceptance criteria

- [ ] Identify what evidence can establish the effective Patchbay endpoint inventory. Specify behavior when the inventory is incomplete or an endpoint is configured but unavailable.
- [ ] Record the portable first-run workflow, how local settings select a managed destination and optional symlink directories, and what the manifest records for ownership, revisions, and endpoint contributions.
- [ ] Define observable outcomes for unchanged files, renamed shortcuts, local changes, interrupted sync, and verified removal. Keep the workflow usable without a Patchbay CLI or a preinstalled custom sync skill on the consumer machine.

### Verification

- Demonstrate or document evidence for the needed client capabilities. Work through concrete inputs and expected filesystem results in an isolated home. The gate can use example catalog responses while D1 settles the exact schema.

### Blocked by

- None.

## T1 — Enforce unique Connection Shortcut names

**GitHub issue.** [#58](https://github.com/christianalares/patchbay/issues/58) · `enhancement`

### Parent

[#55](https://github.com/christianalares/patchbay/issues/55)

### What to build

An Owner can create, rename, and retain existing Connections with unique generated shortcut names. A conflicting label produces a clear error through the management surface.

### Acceptance criteria

- [ ] Creating or renaming a Connection to a label that produces an occupied shortcut name fails and preserves the saved Connection and grants.
- [ ] A valid rename preserves the Connection UUID and existing grants while making the new shortcut name available.
- [ ] A retained installation can upgrade or restore through the migration. An unexpected legacy collision preserves existing names and grants.

### Verification

- Use public Owner management journeys and the retained-installation restore seam. Verify an accepted rename and rejection of two differently punctuated labels that produce the same shortcut name.

### Blocked by

- [D1 #56](https://github.com/christianalares/patchbay/issues/56).

## T2 — Discover and fetch shortcuts through the built-in Patchbay Connection

**GitHub issue.** [#59](https://github.com/christianalares/patchbay/issues/59) · `enhancement`

### Parent

[#55](https://github.com/christianalares/patchbay/issues/55)

### What to build

The dashboard shows a permanent built-in Patchbay Connection. A consumer can use the existing MCP tools to list the Connection Shortcuts for its Access Group and fetch a bundle.

### Acceptance criteria

- [ ] The dashboard shows the built-in Connection as installed and protects it from removal. A client with an existing Client Authorization finds its operations through search, describe, and call with the existing top-level tool list.
- [ ] The catalog includes all granted external Connections, including a Connection with zero currently allowed tools or an upstream login that needs renewal. Unrelated upstream discovery failures follow the contract settled in D1.
- [ ] A consumer can fetch the advertised portable bundle and its revision or hashes. A live grant change or authorization revocation prevents the consumer from fetching it using old catalog data.

### Verification

- Drive a running installation through the dashboard and public MCP using two Access Groups. Compare group catalog visibility, bundle bytes, and behavior before and after a live grant change without re-enrollment.

### Blocked by

- [T1 #58](https://github.com/christianalares/patchbay/issues/58).

## T3 — Install and use shortcuts from one endpoint

**GitHub issue.** [#60](https://github.com/christianalares/patchbay/issues/60) · `enhancement`

### Parent

[#55](https://github.com/christianalares/patchbay/issues/55)

### What to build

A consumer can ask an agent to sync from one configured endpoint, install and invoke a generated shortcut, and run sync again after a Connection or grant changes.

### Acceptance criteria

- [ ] With the existing MCP setup and filesystem access, first sync loads or creates the local preferences, installs a shortcut, and records ownership in the manifest. The flow works without a Patchbay CLI or a preinstalled custom sync skill. Direct installs and configured symlink destinations are supported.
- [ ] Invoking the shortcut scopes discovery and dispatch to the intended Connection under current permissions.
- [ ] An identical rerun skips file writes. A valid rename or revoked grant reconciles unchanged managed files and links. Local edits, handwritten skills, and unrelated links are preserved and managed conflicts are reported.
- [ ] A catalog failure leaves the local files unchanged and reports the failure.

### Verification

- Exercise an isolated client home and skills directory against a running installation. Verify observable files, symlinks, conflict reporting, and a harmless tool call through the selected Connection.

### Blocked by

- [D2 #57](https://github.com/christianalares/patchbay/issues/57) and [T2 #59](https://github.com/christianalares/patchbay/issues/59).

## T4 — Reconcile shortcuts across configured endpoints

**GitHub issue.** [#61](https://github.com/christianalares/patchbay/issues/61) · `enhancement`

### Parent

[#55](https://github.com/christianalares/patchbay/issues/55)

### What to build

A consumer can sync from multiple configured group endpoints into one managed destination. Shared Connections appear once, and removing an endpoint drops only the shortcuts that lose their last contribution.

### Acceptance criteria

- [ ] The same Connection granted through two endpoints produces one shortcut. Removing either endpoint leaves the shared shortcut when the other still grants it. Re-adding an endpoint restores its unique shortcuts.
- [ ] A configured endpoint that needs authentication keeps its last known contribution while reachable catalogs sync. Incomplete inventory protects contributions whose removal cannot be verified. All-catalog failure leaves local files unchanged.
- [ ] Each managed destination follows one client setup’s inventory. A shared shortcut uses the endpoint that permits the requested action while honoring an explicitly selected Access Group.

### Verification

- Use two group endpoints with shared and distinct Connections. Drive additions, verified removals, unavailable or unknown endpoints, and differences in live tool permissions through the same isolated client journey as T3.

### Blocked by

- [T3 #60](https://github.com/christianalares/patchbay/issues/60).

## H1 — Accept a real-client Connection Shortcut sync

**GitHub issue.** [#62](https://github.com/christianalares/patchbay/issues/62) · `ready-for-human`

### Parent

[#55](https://github.com/christianalares/patchbay/issues/55)

### What to build

Confirm that a consumer can discover sync, install shortcuts, and invoke one in a real filesystem-capable MCP harness.

### Acceptance criteria

- [ ] Use an existing Client Authorization and the known top-level MCP tools to discover sync under the built-in Patchbay Connection.
- [ ] Run first sync into a skills directory the harness discovers and invoke the generated shortcut against the intended Connection.
- [ ] Run sync after a verified Connection or endpoint change. Record the resulting update and which endpoint inventory and filesystem capabilities were available in the harness.

### Verification

- Record the real client, configuration and observed outcome without exposing credentials. Preserve any known compatibility limits. Obtain Owner acceptance of the journey.

### Blocked by

- [T4 #61](https://github.com/christianalares/patchbay/issues/61).
