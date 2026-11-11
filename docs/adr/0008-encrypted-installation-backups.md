# Export and restore encrypted installation backups

The first version includes encrypted installation export/import through the CLI, covering configured connections, required credential/key material, Access Groups, and relevant authorization state. This supports recovery and migration between a local computer and container/cloud hosting without manually rebuilding the installation. Restoring a backup does not guarantee that provider credentials remain valid or that clients can keep using a changed public origin.

The user accepted this capability on 2026-10-23. [ADR 0018](0018-restore-with-fresh-local-authority.md) and the [D7 contract](../design/backup-restore-contract.md) settle the format, consistent capture, compatibility, fresh restore authority, repair and publication rules; implementation and public-behavior verification remain #31/#32.
