Standards follow-up: **the original finding is resolved; no outstanding or new Standards findings in the exact five-file delta.**

Reviewed:

`git diff 1a2eb9b0b5e7a928e637bd6a37bf320ed53888d3...eb571ad6f710effd790e4f92022bdf1094aecdb0`

Both test callbacks now have explicit blocks and `return` statements, satisfying `docs/agents/code-style.md:8`. The shared `consumerRecords.revoke` change remains focused on grant-record deletion, preserves existing service/adapter boundaries, and introduces no additional documented-standard breach or actionable **possible** Fowler smell. Original review reports remain preserved separately.

Applied all twelve original heuristic obligations as judgments, with repository overrides and tooling exclusions retained.

Actual tools confirmed `/bin/zsh` 5.9, the assigned worktree, clean status before/after, all three resolving refs, and unchanged HEAD `eb571ad6f710effd790e4f92022bdf1094aecdb0`. The original-baseline comparison from `3b7f4bd36350e9f43856e917f159c83e65938dfd` remains nonempty: 21 files, two commits. Exact-delta `git diff --check` passed.

No edits, builds, tests, installs, tracker writes, or spawning performed. I did not inspect running-test outputs or claim their results.
