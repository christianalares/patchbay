**Spec: 1 finding; worst P1.**

- **[P1] Unexpected non-signal crashes do not restart.** D1 requires the Agent to “restart[] after a process crash” ([installation-contract.md:56](/Users/christian/.codex/worktrees/t24-native-service/patchbay/docs/design/installation-contract.md:56)). [service-host.ts:23–24](/Users/christian/.codex/worktrees/t24-native-service/patchbay/apps/cli/src/service-host.ts:23) discards the foreground exit code and returns success whenever no signal caused termination. An uncaught exception or unhandled rejection exiting nonzero **after readiness** therefore becomes adapter exit zero. With `KeepAlive.SuccessfulExit=false` ([macos-service-manager.ts:146](/Users/christian/.codex/worktrees/t24-native-service/patchbay/apps/cli/src/macos-service-manager.ts:146)), launchd leaves the installation stopped. Distinguish startup rejection from unexpected failure after readiness and verify that latter boundary; the two SIGKILL cases cover different exits.

No unasked extra behavior found. The Intel release workflow/driver is explicitly authorized.

**Evidence limits:** Focused native passes and actual current-CLI Linux guard evidence are recorded. The final whole-suite/cache gate and Intel execution remain pending. Logout/reboot acceptance correctly remains H5 #40. The earlier PTY install failure remains unexplained; subsequent passes do not establish its cause or connect it to this finding.

Reviewed all changed production, tests, documentation, and Intel driver/workflow. End HEAD remains `d97c75d0cfc6fda97836e0fd871da1a33bb65630`, status clean, with all 598 manifest file-content hashes matching.
