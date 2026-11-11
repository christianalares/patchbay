**Spec follow-up: original P1 cleared. Zero outstanding findings; worst: none.**

D1 requires the Agent to “restart[] after a process crash” ([installation-contract.md:56](/Users/christian/.codex/worktrees/t24-native-service/patchbay/docs/design/installation-contract.md:56)). The foreground server now reports readiness privately; the adapter waits for child closure and requests restart for unexpected post-readiness exits ([service-host.ts:24–52](/Users/christian/.codex/worktrees/t24-native-service/patchbay/apps/cli/src/service-host.ts:24)). The shell guard preserves that restart request while stopping ordinary missing-runtime/entry failures without a persistent startup loop.

The corrected marker-consuming fault demonstrates historical failure and current recovery. Recorded checks cover all three process boundaries, credential/consumer continuity, missing-adapter recovery, and graceful drain with installation ownership retained. Unknown host observations now fail closed; pending startup observations cannot become fabricated absence or success.

No additional missing, partial, wrongly implemented, or unasked behavior found. The Intel workflow remains explicitly authorized.

**Evidence limits:** Initial timer-after-await attempts are invalid harness evidence. The first PTY failure and later pre-fault install failure retain unestablished causes; subsequent passes and the observation correction do not prove those causes. The final whole-suite/cache gate and Intel execution remain pending. Logout/reboot and Owner acceptance remain H5 #40.

End HEAD remains `18dc01375103a4be33918a1567159392d00cf2f2`, status clean, all 601 manifest content hashes match, and diff whitespace checks pass. No source or runtime mutations performed.
