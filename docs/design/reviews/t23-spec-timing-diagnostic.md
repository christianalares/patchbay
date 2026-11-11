The strongest hypothesis is the test harness’s five-second cancellation:

- `installation.ts:127–130`: `.result()` sends `SIGTERM` after five seconds.
- `backup-command.ts:358–370`: `SIGTERM` aborts the restore signal.
- `restore.ts:99–110`: abort kills the validation child.
- `restore.ts:367–380`: cancellation becomes `BACKUP_INVALID`.

`restoreFixture.restore()` returns the same launcher without extending that timeout. The real deadline test avoids it by polling for exit before calling `.result()`.

The failing case’s recorded 11.8-second total is consistent with this explanation, but does not prove it. If timing rules it out, the relevant additions since `4ea1884` are active consumer-record/Owner-session schema validation, strict consumer Session payload validation, Activity validation, and tool fingerprint checks.

No reproduction, runtime changes, or approval issued. Evidence was sent to root and the worker.
