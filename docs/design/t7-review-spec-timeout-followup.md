No unresolved or new Spec findings in `aee549a1b3a6a52246e8d6cc003d95848b1b90a4`.

The timeout mapping satisfies D4’s required safe `CALL_TIMEOUT` category. Actual installed SDK source confirms that both modern negotiation probes and protocol request timers emit `SdkErrorCode.RequestTimeout`. [Discovery handling](/Users/christian/.codex/worktrees/t7-tool-dispatch/patchbay/packages/services/src/remote-mcp.ts:90) and [invocation handling](/Users/christian/.codex/worktrees/t7-tool-dispatch/patchbay/packages/services/src/tool-invocation.ts:131) recognize that public class/enum without inspecting or forwarding exception text. Dispatch uncertainty remains attached, budgets and zero-retry behavior remain intact, and the public handshake regression is unchanged. The prior credential-rejection fix remains present. No scope expansion found.

Actual-tool audit verified the exact cwd, clean detached HEAD, refs, one commit, and nonempty five-file delta from `ce404797a5dfd6de0aa135d39f4e3f59bcf35491`. Reviewed both changed application files, surrounding error/cleanup paths, installed SDK implementation, relevant contracts and regression assertions. No edits, tests, builds, installations or tracker mutations performed.

The recorded full-suite failure remains explicit; the complete rerun is pending.
