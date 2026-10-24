# T23 — Restore and migrate an installation safely

Issue [#32](https://github.com/christianalares/patchbay/issues/32), fixed clean baseline `56125d2d36887c620d05b04f3d6f38058bd21d95`.

Acceptance to public verification checklist, recorded before implementation:

- Authenticate bounded container bytes before parsing/extracting SQLite; reject corrupt, unsupported, identity-mismatched and hostile-schema fixtures derived from real exports.
- Validate offline against explicit release-owned T22/current migration profiles, with child heap/deadline limits, integrity, foreign-key, persisted-payload and credential authentication checks.
- Publish only a complete private fresh sibling directory while holding the same installation lock; preserve existing usable installations, both race orders and uncertain publication.
- Preserve stable identities/configuration/history while replacing all local authority unpredictably on every restore, including repeat same-archive recovery and new-password enforcement.
- Require independent group policy review, exact static binding review/test, fresh OAuth consent and independently reviewed/current-key catalog refresh; prove zero automatic provider traffic.
- Expose safe persistent repair reports and CLI/Owner Settings repair parity, including same/changed origins, callback/client repairs and external-effect limits.
- Execute the real retained T22 launcher to create/export state and restore/migrate it through the new CLI; normal restart preserves credentials issued after repair.

Implementation and evidence are in progress. No completion or acceptance is claimed by this checklist.
