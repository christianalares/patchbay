# Delivery workflow

## Start from current evidence

Read the root agent instructions, the current parent specification and comments, the selected issue and comments, relevant ADRs, and live blockers. The [implementation handoff](../design/v1-implementation-handoff.md) records the published plan and initial starting point; live GitHub state takes precedence as work progresses.

The owner approved the v1 breakdown and its public testing direction. Decision gates remain unresolved until their contracts and evidence are recorded. Do not reopen accepted product choices merely because a new session starts. Resolve routine compatible implementation choices autonomously; surface consequential product/security conflicts explicitly.

Choose a bounded issue whose native blockers are closed and whose conditional/external prerequisites are satisfied. Decision gates close with a recorded decision; implementation slices close with verified behavior; real-world/owner checks close with their own evidence. Keep the parent spec open while any agreed implementation or acceptance criteria remain unmet.

## Implement and review a bounded slice

Record the starting commit SHA before implementation so the review has a fixed baseline. Work on a focused branch, preserve unrelated changes, and keep the originating issue reference in commits or the delivery record. Claim only the work actually being done; there is no configured project board to update.

Use `implement` for a selected implementation slice and `tdd` where behavior benefits from it. Reuse the approved seam of a running installation with temporary durable state and controlled upstream HTTP services, driven through public interfaces and relevant browser/CLI journeys. Prerequisite decisions must settle the concrete contracts and seam before coding affected behavior.

Run available type, lint, relevant behavior tests, and the full test suite at the end. At the initial planning baseline there are no application commands or tests; T1 establishes the runnable workspace and its checks.

The installed `code-review` compares committed changes using `<baseline>...HEAD`. Make a local checkpoint commit before invoking it so the implementation is in that diff. Commit any review fixes and verify them before declaring the slice complete. Review against the current originating issue/spec and repository standards; a committed checkpoint is not itself proof of completion.

Record checks actually run and their results, preserve unresolved failures, and verify issue labels/state/relationships after updates. Move to the next eligible bounded issue only after recording the selected slice's outcome. Parallel implementation requires dependency-free work, isolated worktrees, and an integrator, and must be authorized for the session.

## Preserve release acceptance

Provider fixtures do not prove that intended accounts work. Synthetic OAuth does not prove Claude Code, Cursor, Raycast, or ChatGPT interoperability or cloud reachability. Retain real provider/client checks, unattended-consumer restart checks, owner UX acceptance, and platform lifecycle evidence as their published acceptance issues.

Cloud test environments, provider account access, human consent, and publication destinations remain explicit prerequisites. Planning approval is not evidence that any integration, deployment, or acceptance check has succeeded.
