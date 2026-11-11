## Spec second follow-up

No new Spec findings in `2186c65...bcb2b38`.

The completion reservation now returns D4’s existing `SERVER_BUSY` failure with retry guidance. Terminal admission returns `SERVER_STOPPING`, while an active backup fence retains `BACKUP_BUSY`. The shared failure factories preserve existing tool-execution behavior.

The parameterized public handoff case covers both backup and shutdown boundaries, including zero provider effects and successful ciphertext delivery for backup.

Both original P2 findings remain resolved. Verified clean HEAD `bcb2b38f12a434588774b4c058bc96c846ff9895` and the preserved original report hash. No builds or tests run during this review.
