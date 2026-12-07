# Client grant cutover

This contract resolves [#147](https://github.com/christianalares/patchbay/issues/147) for [per-client Connection Grants](../adr/0038-give-each-client-authorization-its-own-connection-grants.md). The startup and recovery boundaries follow the [installation contract](installation-contract.md#durable-storage-and-migrations) and the [backup and restore contract](backup-restore-contract.md).

## In-place upgrade

Take the grant snapshot from saved authorization, membership, Connection, and tool observations under the upgrade's storage lock. Use the existing Workspace selection, Personal ownership, current Shared Member Connection Grants, and saved tool policy. Preserve the authorization identity, issuer, resource, and refresh state. Keep already scoped grants intact and leave inactive authorizations inactive.

Carry forward each positively known, currently permitted tool's saved identifier, definition fingerprint, and observation revision. A temporarily unreachable provider can retain its eligible saved selections while live readiness and dispatch checks still apply. A Connection paused for offboarding or pending recovery, a rejected or inactive binding, and an unavailable or unobserved definition supply no tool grants. Repair or discovery makes tools eligible for explicit grants. The upgrade uses local saved state. It preserves Connection IDs, settings, saved observations, and encrypted provider credentials. It makes no provider requests.

If a Connection was visible in the old inventory and had no eligible saved tools, carry over its Connection selection with zero tool grants. This preserves the visible inventory and explicitly denies provider dispatch. A currently excluded, paused, or recovery-gated Connection is outside that inventory. The user can later add explicit grants from the dashboard.

If preserving the complete grant would exceed the supported 4,096-tool limit or the applicable backup record size limit, reject the upgrade before readiness and roll back its changes. Give the operator a safe identifier for the affected Client and instructions to return to the prior release, narrow its Workspace access there, or revoke that Client and reconnect it after upgrading. Preserve all Connection data. Never truncate a grant or save a grant that the dashboard cannot edit and a supported backup cannot carry.

## Older backups

Validate previously supported SQLite and PostgreSQL backup versions against the exact release-owned migration history and archived schema. Apply cutover changes inside the existing stopped restore and publication boundary. Preserve the supported Workspace, Connection, and member policy data and apply the existing repair gates. Discard retired Bot identities, grants, and tokens from restored live state at cutover. The fresh restore authority epoch invalidates archived OAuth credentials, and newly authorized Clients choose their grants through the OAuth consent flow. Pending Shared Workspace reviews on previously restored installations retain their Member policy and require the digest of the updated review.

## Retired Bot listener

Reject an explicit Bot-only listener configuration before readiness with a migration message. Follow the [operator cutover procedure](../operations/public-consumer.md#replace-a-retired-bot-listener) to remove `--public-bot`, `--public-origin`, and `--public-port` from the retired listener’s configuration and remove its proxy mapping. New Clients use the collaborative OAuth endpoint shown on **Clients**.

## Retained-installation verification

- Start the prior release with existing OAuth Clients, Personal and Shared tools, independent member and Workspace settings, an observed tool with a temporary upstream outage, a paused Connection, and an unobserved Connection. Restart the same saved installation on the target release. Compare old and new inventory, verify permitted and denied calls at the controlled provider, and refresh the original authorization against the same resource. Verify that recovery or a later observation introduces no automatic grant.
- Upgrade a retained authorization above the supported grant limit. Verify the actionable error, unchanged durable state, and continued use of the prior release. Narrow or revoke the affected Client, retry, and verify that the Connection settings remain usable.
- Restore pre-cutover SQLite and PostgreSQL archives containing an OAuth Client and a Bot. Verify that the Workspace and Connection state can be reviewed and repaired, the archived credentials fail, and new OAuth approval exposes only explicitly selected tools.
- Start from a retained Bot-only listener configuration to verify the error and zero listeners admitted. Remove the obsolete options, restart, and verify that the migrated OAuth authorization still works. Exercise the installation-level Access Group listener in its normal profile if affected.
