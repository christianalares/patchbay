Original P2 is addressed. [consumer-records.ts:116](/Users/christian/.codex/worktrees/t9-revoke-authorization/patchbay/packages/services/src/consumer-records.ts:116) now deletes only grant-indexed records that are unconsumed or already expired. Still-unexpired consumed payloads and their original expiry values remain untouched, satisfying D3’s retention requirement. Existing expiry cleanup can remove them afterward.

The shared revocation transaction still commits the authorization tombstone and removes its Grant. Protocol reads and stale descendant writes reject revoked bindings, and final provider handoff still rechecks current authority under the same coordinator. Retention therefore does not restore credential usability or affect sibling authorizations/browser enrollment proof.

No new or outstanding exact-delta Spec findings or scope creep found. The two test callback changes preserve their behavior; delivery documentation accurately distinguishes source verification from public test evidence.

Actual tools verified the assigned checkout, `/bin/zsh`, `/usr/bin/git`, and `gh`. Both comparison refs resolved, the five-file three-dot diff was nonempty, status remained clean, and HEAD stayed `eb571ad6f710effd790e4f92022bdf1094aecdb0`. I ran no builds, tests, installs, edits, or tracker mutations and do not claim the worker’s checks as my execution.
