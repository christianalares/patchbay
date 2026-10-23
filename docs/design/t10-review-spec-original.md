**[P2] Handle stdout errors after reset commits** — [secret-output.ts:56](/Users/christian/.codex/worktrees/t10-reset-access/patchbay/apps/cli/src/secret-output.ts:56).

Issue #19 requires “structured output, safe errors”; D3:63 specifies recovery through “a fresh password-checked reveal” after a lost reset response. With `reset-access --output … --json`, a downstream reader closing stdout before the receipt produces `EPIPE`. `writeOutput` rejects its promise through the callback but installs no stream `error` listener anywhere in the CLI. [Node 24 documents](https://raw.githubusercontent.com/nodejs/node/v24.21.0/doc/api/stream.md) that the error event follows that callback. The unhandled event can terminate the process before cleanup and `RESET_OUTPUT_UNCONFIRMED` translation, leaving a committed reset reported as a raw crash without reveal guidance.

Handle stdout’s error event through the delivery lifecycle and verify a closed receipt pipe after a committed reset.

No additional missing requirements, incorrect behavior, or scope creep found. The full diff, applicable source/contracts, delivery evidence, and current #1/#19 bodies/comments were reviewed; sole native blocker #16 is CLOSED.

Final checkout remains clean at `639d55ea5dddf3b2091d6bbb2d5b71bd18b1cd71`, with a nonempty diff against `9d876e5037869ed5482b08dbeff9c5d7c1cbff52`. No files changed or tests run.
