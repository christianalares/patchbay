# T23 restore and migration delivery

Issue: [T23 — Restore and migrate an installation safely (#32)](https://github.com/christianalares/patchbay/issues/32). Fixed implementation baseline: `56125d2d36887c620d05b04f3d6f38058bd21d95`. The accepted [D7 contract](backup-restore-contract.md), [ADR 0018](../adr/0018-restore-with-fresh-local-authority.md) and D1–D6 remain authoritative.

## Operator recovery

Stop the source installation and its supervisor. Preserve its complete private directory. Place the encrypted export and its separate backup secret in owned private storage. Restore beside the existing installation into a new, absent absolute directory under an owned mode-0700 parent:

```sh
patchbay backup restore --input /private/recovery/export.pby \
  --data-dir /private/recovery/restored --origin https://patchbay.example \
  --backup-secret-file /private/recovery/backup-secret \
  --password-file /private/recovery/new-owner-password --yes --json
```

Secret input files must be owned regular single-link mode-0600 UTF-8 files in a private directory. Backup secrets never belong in arguments or environment variables. Hidden prompts are available interactively; replacement Owner passwords are confirmed and must differ from the archive. A source without an Owner remains setup-required. There is no backup secret reset or escrow.

Success means complete validated local state was published. Select that directory in the stopped supervisor and supply the destination's normal runtime/network flags, then start it. Never serve source and recovered copies together. Log in with the new Owner password and open Settings → Recovery review. Enroll a new Management Credential for CLI use. Register and authorize every consumer again against the destination's exact MCP URL; all archived local credentials remain inactive even at an unchanged origin.

Review each Access Group's archived grants/tool rules against its current policy before enrollment. For each Connection, confirm exact endpoint/network/account/resource and OAuth application/scopes. Static credentials require an explicit bounded probe after review. OAuth requires fresh consent, confirmation, and a probe; archived refresh tokens never provide fallback. Separate Private/Work Connections remain separate, and the report identifies known same-issuer/application coupling. Moving origins also requires provider callback registration and new client discovery/registration; DNS, TLS, public reachability and provider registration remain operator work.

For configured catalog sources, independently review the exact URL/catalog identity/key fingerprints and enter any higher known sequence/provider floors. Explicitly acknowledge unknown post-backup key removals, tombstones and floors. A successful current-key, fresh authenticated refresh is required before automatic ingestion and source-derived new setup/apply. Retained and independently raised floors survive export and repeated restore, scoped by catalog identity. A failed refresh keeps repair pending.

The same password-checked operations are available through authenticated online CLI management:

```sh
patchbay backup repairs --profile recovered --json
patchbay backup review-group --profile recovered --input-stdin
patchbay backup review-connection --profile recovered --input-stdin
patchbay backup review-catalog --profile recovered --input-stdin
```

Review JSON uses the matching shared contracts in [restore.ts](../../packages/contracts/src/restore.ts). Group input includes `id`, current `revision`, `currentPassword`, and `confirm:true`. Connection input also includes exact `endpoint`, `network`, archived `account`/`resource`, and the public `oauthSetup` when OAuth applies. Catalog input includes current configuration `revision`, exact `source`, `keyIds`, `currentPassword`, `minimumSequence`, `providerFloors`, and `acknowledgeUnknownPostBackupRevocations:true`. Use bounded stdin rather than shell arguments for password-bearing JSON.

`restore-report.json` is the private publication-time receipt. The installation database owns the changing repair status exposed by Settings and `backup repairs`; the receipt is not rewritten after every review.

## Validation and publication

The local restore service validates custody, absence, framing, suite/version and free space before fixed asynchronous scrypt. It streams authenticated decryption into private sibling staging. No manifest parsing, SQLite open or migration occurs before GCM authentication succeeds. Strict UTF-8/JSON rejects duplicate keys, unsafe numbers, unsupported fields and component disagreement.

An isolated offline validation child has a 256 MiB JS heap, verified SQLite `hard_heap_limit` 128 MiB and `trusted_schema=OFF`, private temporary storage, row/text/JSON limits, and the parent's real 180-second operation deadline. It compares all schema objects to release-owned committed migrations before domain queries and runs integrity/foreign-key, identity/key/publication, recognized domain/payload, binding and AEAD checks before and after migration/reset. It accepts the exact T22 0020 history and current 0021 history, independently of producer semver. Inactive `restore_history` categories receive their original schemas, archived authority epochs and credential binding checks too.

Fresh random authority, enrollment passwords and protocol keys are generated on every restore. Owner/session/Management Credential/bootstrap/consumer/update/consent history stays inactive. Durable throttles retain their original windows; Activity older than 30 days at restore time is removed. Application migrations and resets occur only in staging. The same D1 lifetime lock inode stays held across final rename and parent fsync. Files and directories are synced before success; racing usable destinations are preserved. A post-publication failure reports unconfirmed publication and preserves the possible result. Cleanup failure reports private plaintext staging explicitly. Native filesystem calls retain D7's non-preemption limit.

## Test-first evidence and checkpoints

Public seams are the actual CLI, running installation, protected Owner/management API, browser, MCP protocol and controlled providers. Malformed artifacts are transformations of real encrypted exports; tests never fabricate active domain database rows. Native dependency/FS/signal controls are test-only preloads and create no application debug endpoint.

The first `red-1.log` is a missing-build setup failure, not a behavioral RED. After baseline build, `red-1b.log` genuinely fails because `backup restore` does not exist. Later genuine REDs cover live group/static repair gates, corrupted stored credential AEAD, catalog trust state, missing Recovery review UI, and raised catalog floor loss on re-export/re-restore (`42` expected, `0` received). Early catalog failures before the intended assertion exposed canonical default normalization; those raw failures remain distinct. Original authority26.6s and OAuth13.3s cases are first-attempt regression GREENs, not relabelled REDs.

Clean checkpoint `4ea188483a9bb56090cbfeafa60c5c016c18d3ee` passed 12 focused cases using two workers in 1.5 minutes; raw log `/tmp/patchbay-t23-checkpoint-focused.log`, SHA-256 `e142d77e28070322839f2b49e56e8c9282d7b335714164940a0c07e90b946699`. The later 15-case expanded run passed in 2.0 minutes but had a late overlapping services typecheck/build; it is exploratory evidence, not a frozen-source gate. No broad repeat was run solely to replace it. The final clean complete gate below supplies source-pinned proof.

The supplied retained T22 archive is unchanged: 264,006,603 bytes; SHA-256 `3f2842a8043517e8583b739c7b5e0d7b920f86cc6423182512f74d9cdb23829d`; producer `92c30f2a0100ddd95889f9ab6b5dbe4d5ff36bcc`. Its actual extracted `bin/patchbay` launcher creates Owner/Connections/group policy and exports a real 0020 installation. Current restore migrates that export; public identity/IDs/policy and independent static repair/probe are verified. No old release was rebuilt. Initial migration test failures were harness mistakes (wrong grant method/path and status property), preserved in `migration-first/second/third.log`. The extraction remains stable through the final complete gate; Turbo narrowly passes `PATCHBAY_T22_LAUNCHER` to its uncached test task so this case does not silently skip.

A repaired current 0021 installation is genuinely re-exported and restored again; malformed archived enrollment AEAD is rejected before a second publication. The catalog test also exports an installation after an independently raised floor and failed refresh, then restores that real new-schema export and verifies its floor survived. Its genuine floor RED and targeted GREEN remain `/tmp/patchbay-t23-red-floor-roundtrip.log` and `/tmp/patchbay-t23-green-floor-roundtrip.log` (GREEN 18.6s).

The initial empty-group UI images are preserved by root at `/tmp/patchbay-t23-first-ui-qa/`; they are superseded by final populated review-required QA below. A prior richer image set was cleared by the next Playwright run before copying and is not claimed as retained evidence.

The exclusive four-case targeted run covered real deadline, cleanup, UI and changed-origin recovery: the first three passed; changed-origin failed in harness readiness polling. After source-URL/launcher binding corrections, the changed-origin case passes 13.2s and verifies exact new issuer/resource metadata, old callback rejection with zero token posts, mandatory new-origin provider setup, fresh consent, no archived refresh fallback, and independent Work gating. The same-origin case remains separately present. An affected run passed UI parity and preservation of Owner counters/original retry window; its changed-origin harness failure is retained. The actual real 180-second deadline passes without a fake timer, terminates the held real derivation child and removes staging. Cleanup failure leaves only private mode-0700 staging, emits its dedicated safe category, and never reports destination success.

The public recipe/update case passes 13.5s: create from the real bundled Notion OpenAPI recipe, preserve its immutable applied digest, stage a real catalog update, export/restore, validate and retain that pending payload as inactive history, and reject its old application without additional provider traffic. Its first failure was a harness property name after successful restore, retained separately.

Final populated [desktop QA](qa/t23/restore-settings-review-required-desktop.png) and [390px mobile QA](qa/t23/restore-settings-review-required-mobile.png) show pending group review, a saved static Connection and configured catalog trust review. They were copied before another Playwright call could clear outputs. The summary presents readable origins and human reset-category labels; exact IDs/policies/bindings/keys remain inspectable. Static Connection setup uses a separate spaced action and appropriate label. Failed password proof retains input and pending state in the browser/CLI parity case.

## Review and final gate

Exactly two fresh, independent fork-none axes reviewed clean `9796bf01d25878ca73f85f7f1d17240551128729` against `56125d2d36887c620d05b04f3d6f38058bd21d95`, with ordered commits `4ea1884`, `9796bf0`. No tracked changes were made until both original reports returned. Exact [Standards prompt](reviews/t23-standards-prompt.txt) and [Spec prompt](reviews/t23-spec-prompt.txt) preserve scope, standards inventory, all 12 labelled Fowler heuristics with repository/tooling overrides, current issue/parent/native blocker and complete D7 obligations. Both read-only originals are preserved verbatim: [Standards](reviews/t23-standards-original.md) and [Spec](reviews/t23-spec-original.md).

Standards found four documented groups (checkbox error association, derived types, named awaited intermediates, multiline arrow blocks) and one duplication heuristic. The confirmation control now exposes its invalid state and associated error; browser verification submits an unchecked confirmation and observes the linked error before verifying failed password input retention. UI types derive from the query registry. Awaited values and multiline returns are explicit. Ordinary OAuth and strict restore validation share the exact credential key/AAD construction, retaining restore's strict input decoding.

Spec found three consequential gaps: catalog review could raise floors during an in-flight refresh; reviewed unfinished OpenAPI Connections could not import the description needed to repair themselves; unsupported inner versions/profiles gave corruption guidance. Clean test checkpoint `528036ddf4a812dda244b0d6e96cd7e13528915a` preserves all three genuine public REDs (`review-red.log`): expected 503/received 200, expected 200/received 409, and expected `BACKUP_INCOMPATIBLE`/received `BACKUP_INVALID`. The preceding new fault-helper typing failure remains separate in `review-red-types.log`; it was corrected before the clean behavioral run.

The known regressions were addressed in a bounded fix batch, committed as `c640dfc63f87d2ff0ec63b89bbc8d4c931ba4de9`. Initial catalog GREEN 18.6s was strengthened by moving the current-floor check past all worker awaits to the synchronous publication boundary. Sequential final affected cases pass: catalog 18.8s, unfinished OpenAPI setup 9.1s, all four inner-version/profile variants 11.7s. Reviewed setup admits local description import while retaining revision/Owner checks and the later probe/consent gates. Explicit compatibility discriminators retain invalid guidance for malformed/authentication failures. There is no invented per-fix vertical history: the three known REDs precede the fix batch. Standards' browser/OAuth regression cases then pass 2/2 in 13.5s.

The first same-axis follow-ups are preserved verbatim: [Standards](reviews/t23-standards-followup.md) clears all its findings at `e3faf7a`; [Spec](reviews/t23-spec-followup.md) confirms the first two fixes but keeps compatibility partially open for required applied Provider definitions and nested prepared-update snapshots. This partial report is retained, not relabelled as approval.

Clean test checkpoint `2ee3c0d66fd868a5839f8d728353107994243365` reproduces that remaining path from a genuine recipe/update export: `applied-version` expects `BACKUP_INCOMPATIBLE` but receives `BACKUP_INVALID`; later variants are unreached in that RED (`required-profile-red.log`). Fault transformations operate only on decrypted exported copies, update canonical definition bytes/digest and reauthenticate nested pending/history payloads with their real archived bindings; no active installation domain rows are fabricated.

The shared required-definition discriminator now covers schema version, setup profile, required capabilities and target protocol version wherever a required applied/update/history snapshot is parsed. Malformed content still follows ordinary strict validation. Its affected public recipe case passes in 24.0s across six version/profile variants: applied, pending update, and archived update history. A fresh password is supplied for the genuinely re-exported restored installation. The same two reviewers are checking the final exact delta; the one clean complete gate remains pending.

The final same-axis reports at `6008160` remain verbatim: [Standards](reviews/t23-standards-final.md) finds no new issue; [Spec](reviews/t23-spec-final.md) identifies one further ordering path where a matching non-null catalog cache masks an unsupported required applied snapshot before that snapshot's discriminator runs. The real-export case now also changes the matching cached definition consistently, removes pending updates from that artifact copy, and expects upgrade guidance for version/profile variants. This reproduction and correction are pending; no complete gate has started.
