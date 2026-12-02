# Delivery workflow

## Start from current evidence

Read the root agent instructions, the current parent specification and comments, the selected issue and comments, relevant ADRs, and live blockers. The [implementation handoff](../design/v1-implementation-handoff.md) records the published plan and initial starting point; live GitHub state takes precedence as work progresses.

The owner approved the v1 breakdown and its public testing direction. Decision gates remain unresolved until their contracts and evidence are recorded. Do not reopen accepted product choices merely because a new session starts. Resolve routine compatible implementation choices autonomously; surface consequential product/security conflicts explicitly.

Choose a bounded issue whose native blockers are closed and whose conditional/external prerequisites are satisfied. Decision gates close with a recorded decision; implementation slices close with verified behavior; real-world/owner checks close with their own evidence. Keep the parent spec open while any agreed implementation or acceptance criteria remain unmet.

## Implement and review a bounded slice

Record the starting commit SHA before implementation so the review has a fixed baseline. Work on a focused branch, preserve unrelated changes, and keep the originating issue reference in commits or the delivery record. Claim only the work actually being done; there is no configured project board to update.

Use `implement` for a selected implementation slice and `tdd` where behavior benefits from it. Reuse the approved seam of a running installation with temporary durable state and controlled upstream HTTP services, driven through public interfaces and relevant browser/CLI journeys. Prerequisite decisions must settle the concrete contracts and seam before coding affected behavior.

Run available type, lint and focused behavior checks for the changed behavior, security boundaries and affected shared paths. Do not run the full suite by default. Use it when broad changes create a concrete risk that focused coverage cannot reasonably address, at an agreed comprehensive verification milestone, or when the Owner requests it. Explain that reason and the expected cost before starting a long run. Do not broaden or repeat passing checks without new changes, failures or unresolved concerns. Documentation-only edits need content and link checks; test-only fixture or synchronization corrections need the affected tests and relevant harness regression. Record exactly which source each result covers. At the initial planning baseline there are no application commands or tests; T1 establishes the runnable workspace and its checks.

By default, the Playwright installation suite runs independent test files with two workers and runs cases within each file sequentially. The [Quality workflow](../../.github/workflows/quality.yml) shards the selected PostgreSQL identity cases across runners and runs cases within each shard concurrently. Keep installation data, ports, subprocesses and output paths isolated. Use `pnpm --filter @patchbay/cli test --workers=1` for a serial comparison. Do not overlap a full suite run with another full run or changes to its source, build output or release assembly.

Choose the check that covers the change:

- `pnpm test:focused <file.spec.ts> [--grep 'scenario']` builds the current source and runs the selected installation tests. It requires at least one `.spec.ts` file and refuses an unfiltered invocation before building.
- `pnpm test:smoke` builds and runs six representative journeys covering Owner login/restart, dashboard navigation, MCP discovery/dispatch, live grants, independent authorization revocation and OpenAPI dispatch. Use it for a shared-path integration check alongside the affected tests; it does not replace their coverage.
- `pnpm test:full` (also `pnpm test`) runs the entire installation suite followed by the cold/fresh-install build-cache regression. Budget roughly 45–60 minutes until a new complete run establishes a lower cost. Reserve it for the reasons above; a routine final check is not itself a comprehensive verification milestone.

The installed `code-review` compares committed changes using `<baseline>...HEAD`. Make a local checkpoint commit before invoking it so the implementation is in that diff. Commit any review fixes and verify them before declaring the slice complete. Review against the current originating issue/spec and repository standards; a committed checkpoint is not itself proof of completion.

Accept worker evidence for the exact reviewed source. On integration, verify that application, test, dependency and release inputs match, then use cached checks and a focused integration smoke check. Cherry-picking identical code alone does not require rebuilding it or repeating the full suite.

Run package and retained-installation upgrade checks when the selected issue requires them or changed launch, build, runtime, schema, credential or restore behavior creates a concrete risk. Target that risk. Otherwise batch comprehensive coverage at coherent milestones: catalog/provider journeys, backup/restore/distribution, and the final release candidate. Reuse an archive when application, dependency, build and release inputs are unchanged; after a harness-only correction, rerun the affected package cases. Record deferred milestone coverage honestly, and never close an issue whose explicit acceptance requires an unperformed check.

Keep one compact outcome per slice with actual commands/results, preserved failures and outstanding requirements. Verify issue labels/state/relationships after updates; avoid repeated status-only documentation commits and tracker narration. Move to the next eligible bounded issue after recording the selected outcome. Independent preparation may continue while checks run without competing writes or oversubscribing the machine. Parallel implementation still requires dependency-free work, isolated worktrees, an integrator and explicit session authorization.

## Preserve release acceptance

Provider fixtures do not prove that intended accounts work. Synthetic OAuth does not prove Claude Code, Cursor, Raycast, or ChatGPT interoperability or cloud reachability. Retain real provider/client checks, unattended-consumer restart checks, owner UX acceptance, and platform lifecycle evidence as their published acceptance issues.

Cloud test environments, provider account access, human consent, and publication destinations remain explicit prerequisites. Planning approval is not evidence that any integration, deployment, or acceptance check has succeeded.
