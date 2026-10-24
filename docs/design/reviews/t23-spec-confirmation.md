The remaining P2 is resolved at `1459b23`. Required applied snapshots now pass compatibility validation before catalog-cache parsing in both domain-validation passes. Pending and archived update snapshots are authenticated and classified by the earlier credential pass.

This addresses D7’s requirement that an “unsupported required adapter profile fails `BACKUP_INCOMPATIBLE` with upgrade guidance.” The added regression covers matching applied/cache definitions without a pending update; the retained logs show its genuine RED and subsequent GREEN.

All three original Spec findings are now resolved. No new material Spec findings in this bounded delta.

Read-only source/test/log review; no tests or builds executed. The complete suite remains pending.
