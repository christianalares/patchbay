## Spec follow-up

Both original P2 findings are resolved:

- File and stdin decoding now preserve leading BOM bytes with `ignoreBOM: true`.
- Output reception checks cancellation immediately before linking. Cancellation after linking preserves the artifact and reports unconfirmed publication; stopped export also rechecks after asynchronous staging cleanup.

The new public CLI cases independently authenticate exact secret bytes and cover cancellation before and after publication using real filesystem operations.

No remaining or new Spec findings in `40598cb...2186c65`. Verified clean HEAD `2186c65717741104080c42d6cd634d2bf429bad9` and the original report’s recorded SHA-256. No builds or tests run during this review.
