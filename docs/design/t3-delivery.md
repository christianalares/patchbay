# T3 — Recover administrator access locally

Implementation for [#12](https://github.com/christianalares/patchbay/issues/12), against baseline `4d023ab179cd948ac0d2b8ed13c26a8a23c0cb57`, in the isolated `t3-owner-recovery` checkout. The checkout was clean before editing. The live parent #1, selected issue/comments/labels and native blocker were read; #11 was closed with all three criteria verified. This follows the [Owner access contract](owner-access-contract.md), [installation contract](installation-contract.md), [backup/restore contract](backup-restore-contract.md), and ADRs 0012/0013/0018.

## Delivered boundary

`patchbay owner recover --data-dir PATH` opens the same private installation and exclusive stopped-server lock as setup/server startup. Existing migration, key and authenticated publication validation runs before recovery. Remote URLs/profiles are rejected. There is no HTTP, loopback, browser or email recovery endpoint. Without an Owner the command returns `SETUP_REQUIRED` and directs the operator to setup/bootstrap.

The interactive terminal warns of revocation, asks for confirmation, offers the existing non-secret identifier, and hides the new password. Unattended recovery requires explicit `--yes --password-stdin`; `--identifier` optionally replaces the identifier. Passwords are not argv/environment inputs, trimmed, or printed. JSON failures remain one structured error on stderr; successful JSON carries non-secret recovery metadata and the revocation warning. Recovery creates no session/token.

The shared operation validates/normalizes the identifier and validates the password, then uses the installed Better Auth `1.7.12` public `better-auth/crypto` `hashPassword` export outside the write transaction. A short synchronous Drizzle transaction replaces the existing Owner user/account credentials, advances Owner generation, deletes its sessions and invalidates bootstrap codes. It preserves the Owner ID and does not change the installation ID, key, publication record or authority epoch. Ordinary recovery does not perform D7's restore reset. No new schema or speculative later-feature table/API is introduced.

Management Credentials, Connections, Access Groups and consumer authorization are later slices. Their concrete preservation/token coverage is not claimed here; #22 must bind Management Credentials to the existing Owner-generation boundary and extend recovery regression coverage. The current recovery transaction changes only Owner credentials/generation, Owner sessions and bootstrap state. Browser help and CLI/README guidance give stop/recover/restart/login instructions.

## Public verification and RED/GREEN evidence

Tests use the built CLI/server with private temporary durable directories, public HTTP login/management/session reads and Playwright. Existing T2 fixtures are reused; no private Owner/database-row assertion, internal collaborator mock, production directory or real credential is used. Faults come from files/process limits.

- The first recovery tracer failed at the absent command (exit 1, 3.4 seconds), then passed (1/1, 6.2 seconds). It checks replacement identifier/password, preservation of password spaces, two revoked old sessions, normal fresh browser login, stable public Owner/installation IDs, unchanged key/publication bytes and no secret output.
- Local-only validation failed with `COMMAND_FAILED` instead of actionable `LOCAL_ONLY`, then passed after explicit URL/profile rejection (1/1, 5.7 seconds). It also exercises required unattended flags, stopped-server lock refusal and absent recovery HTTP/auth reset routes.
- The fault-preservation journey passes invalid identifier/password, missing/wrong key, damaged publication/database and an OS file-size write fault. The old password and session remain usable after restart; a normal retry succeeds and revokes the old authority. Its initial wrong-key expectation was corrected from an invented `KEY_MISMATCH` to the existing uniform `KEY_UNAVAILABLE`; that was a test correction, not a product RED.
- Help failed at the missing supported recovery command, then passed after CLI/browser instructions were added. Without an Owner, recovery leaves setup required and the previous bootstrap code usable. The browser page has no input/reset submission and fits desktop/mobile widths.
- A structured-error assertion exposed plain warning text before JSON on stderr (3.0 seconds). The correction keeps JSON failures parseable and puts the effect warning in the successful machine receipt; interactive/text mode still warns before confirmation. All four recovery tests subsequently passed in 25.5 seconds. Final browser stale-content and password-argv refusal checks were added before the complete suite.

Manual developer QA used a separate private temporary installation through a real PTY. Cancellation returned `RECOVERY_CANCELLED`; confirmation showed the existing identifier default, accepted Enter to retain it, and hid the replacement password. After starting the server, public login rejected the old password (401) and accepted the replacement with the retained identifier (200). No password appeared in terminal output. This is developer QA, not #40 Owner acceptance.

## Checks and independent review

Frozen install passed on Node 24.21.0, pnpm 12.6.0, macOS arm64. Typecheck, lint and build pass. Final full-suite and committed-source independent Standards/Spec reports are recorded below. The linked-workspace/cache pipeline is unchanged.

Desktop/mobile recovery screenshots are produced by the public browser test. Visual inspection found no clipping at 1280×900 and 390×844. The final paths and full-suite results are recorded with final delivery evidence. Published release/platform acceptance, real provider/client behavior and subjective Owner acceptance remain separate gates.

## Committed independent review

Checkpoint `dffad2c53cc794b5d69c47dff70c9187399eb989` contains the complete implementation. Both refs resolved and the seven-file diff was nonempty before dispatch. Captured commands: `git diff 4d023ab179cd948ac0d2b8ed13c26a8a23c0cb57...HEAD` and `git log 4d023ab179cd948ac0d2b8ed13c26a8a23c0cb57..HEAD --oneline`; the commit list was `dffad2c feat: recover Owner access through the local CLI (#12)`. Two fresh actual-tool read-only agents ran in parallel with that exact worktree/baseline/pinned HEAD. Standards received all repository guides and the full twelve-smell baseline. Spec fetched live #12/#1 and #11 closure and read the current contracts. Neither reviewer changed files or tracker state or duplicated the full test run.

### Standards — initial report

Verified the exact worktree, both refs, clean checkpoint HEAD `dffad2c`, commit list, and seven-file comparison. Read all supplied standards and relevant contracts/ADRs. `git diff --check` passed; all 18 local documentation-link targets exist. No files changed or broad checks run.

Three documented readability violations:

- `packages/services/src/owner.ts:227–255`: `tryCatch(() => db.transaction(...))` uses a multiline implicit-return arrow. `docs/agents/code-style.md`, Readability, requires “explicit blocks and `return` statements for multiline arrow-function return expressions.” Add the callback block and explicit return.
- `apps/cli/src/owner-command.ts:127–134`: the awaited identifier prompt is embedded in conditional/defaulting expressions. The same guide requires naming awaited intermediate results before transforming them. Assign the prompt response, then apply the existing-identifier fallback.
- `apps/cli/tests/recovery.spec.ts`: nested awaited result/property extraction repeats throughout—for example, `expect((await installation.setupOwner(identifier, password)).code)`. These breach the same awaited-intermediate rule. Name each response/result before asserting its fields.

These rules are not enforced by the configured Biome checks. No additional baseline smells or architectural-boundary violations found.

### Spec — initial report

Spec review: **0 findings**. Reviewed the exact clean checkout at pinned checkpoint against the baseline, confirmed the single commit/nonempty diff, and fetched live #12 body/comments/labels/native blocker, parent #1 body/comments and #11 closure with the explicit repository. #11 remained closed and #12 open/ready-for-agent.

- Missing or partial requirements: None found within the bounded recovery slice.
- Unrequested behavior or scope creep: None found. Later Management Credentials and consumer/provider features remain deferred.
- Incorrect implementation: None found. Recovery uses existing private installation validation and exclusive locking, requires explicit unattended confirmation/stdin, hashes outside the synchronous transaction, atomically replaces credentials/increments generation/deletes Owner sessions/bootstrap state, and preserves identity/key/authority epoch. Browser recovery remains instructions only.

Read the requested contracts, ADRs, delivery records and applicable guides. Inspected the CLI/service implementation, inherited installation/auth boundaries, and all four new public recovery tests. `git diff --check` passed; final status remained clean. This was read-only source/spec review; no application tests or independently running full suite/cache regression were duplicated. Concrete Management Credential and future resource-preservation tests remain later slices’ responsibility; human acceptance is unverified.

### Corrections and checkpoint checks

The correction adds an explicit callback block/return, names the prompt result before defaulting, and names awaited public test responses before inspecting them. It changes no recovery behavior or test expectations. All three documented groups are addressed; independent follow-up and corrected-source final verification are recorded below.

At the initial checkpoint, frozen install, typecheck, lint and build passed. `pnpm test` passed **39/39 application tests** (22 installation, 13 Owner, four recovery) in 3m16.371s orchestration, then the unchanged fresh-install/cache regression in 24.30s: five cold `MISS` tasks and five restored `HIT` tasks, with successful public Owner journeys in both builds. There was no application/cache failure. The structured-output defect described above was caught and corrected before this checkpoint.

### Standards — corrected-source follow-up

Pinned correction `8850b2634d91cf446165b2517614ca4e23bfd822`: **0 outstanding findings; all three original groups resolved.** Owner recovery now uses an explicit callback block and return. Identifier prompting names the awaited response before applying its fallback. Recovery tests name awaited results before inspecting or asserting them. No new documented-standard violations or judgment-only baseline smells found.

Verified the exact worktree, all three refs, clean correction HEAD and both commits. Reviewed the correction diff against the previously reviewed baseline comparison. The complete baseline comparison remains seven files; `git diff --check` passed, and all 18 local documentation-link targets exist. Read-only review only; no source, Git, tracker or skill changes, and no broad tests duplicated.

### Spec — corrected-source follow-up

Pinned correction `8850b2634d91cf446165b2517614ca4e23bfd822`: **0 findings; initial result remains unchanged.** Verified the exact clean worktree and all supplied refs, expected two commits, and complete correction diff. Re-fetched current #12 body/comments/labels and native blocker state. #12 remained open/ready-for-agent with #11 closed; current D2/D7 remains compatible. No missing/partial requirements, unrequested scope or incorrect implementation found.

The explicit transaction callback return preserves synchronous execution and error handling. The named identifier prompt preserves explicit identifiers, the existing default, empty-response fallback and unattended stdin behavior. Named test responses preserve every request, assertion and ordering. Delivery documentation keeps Standards and Spec reports distinct and records verification limits accurately. `git diff --check` passed; no mutations or duplicated application/full-suite/cache run. Earlier limits concerning future-feature preservation coverage and human acceptance still apply.

## Final verification and handoff

Application source ended at corrected commit `8850b2634d91cf446165b2517614ca4e23bfd822`; the final evidence update is documentation-only. On the same Node 24.21.0/pnpm 12.6.0/macOS arm64 host:

- `pnpm install --frozen-lockfile` — passed before implementation; dependencies/lockfile remain unchanged.
- `pnpm format` — passed; only the intended source/test files needed formatting.
- `pnpm typecheck` — passed across the workspace after the correction.
- `pnpm lint` — passed across the workspace after the correction.
- `pnpm build` — passed after the correction.
- `pnpm --filter @patchbay/cli test recovery.spec.ts` — **4/4 passed**, 26.2 seconds after the correction.
- `pnpm test` — **39/39 application tests passed**, 3m16.209s orchestration; then the unchanged fresh-install/cache regression passed in 24.12s, with five cold misses, five restored hits and both public Owner journeys passing.
- `git diff --check` and content/relative-link checks for README and this record — passed (two Markdown files, 18 relative links).

Both corrected-source review axes have **0 outstanding findings**. The final application suite includes stale browser-page redirection/content clearing, old-session denial through management and auth reads, replacement browser login, old-password rejection, stable public IDs, lock/local-only/flag/password-argv refusal, missing Owner, bootstrap preservation after refused recovery and meaningful filesystem/process fault preservation/retry. No private Owner/database-row assertion or internal service mock was added.

Final screenshots were inspected and copied outside the managed worktree to `/tmp/patchbay-t3-recovery-desktop.png` and `/tmp/patchbay-t3-recovery-mobile.png`. The instructions are readable without horizontal clipping at 1280×900 and 390×844. This visual inspection and the PTY check are developer QA; #40 remains subjective Owner acceptance. No release rerun was needed for this unchanged dependency/assembly pipeline; the integrator owns source-equivalence, focused integrated recovery verification and any release check.

The worker made no primary-checkout, push, PR, issue or orchestration-ledger mutation. The integrator owns those actions, issue closure and the next eligible bounded issue. #22 retains Management Credentials/remote CLI/Owner credential-change coverage, #31/#32 retain backup/restore, and real provider/client/native/Owner acceptance remains separate.

## Integration verification

The orchestrator cherry-picked the three worker commits as `8f2249a`, `182b0f8` and `d8b0736` onto `codex/v1-integration`. The complete tree initially matched worker final `d478b0bdf2201292721d7c82bffdf32b9b36deb0` exactly; later integrator edits affect delivery/selection documentation and the compatible D2 stopped-local CLI clarification only. No application source changed after independent review.

Frozen install, build, typecheck and lint passed in the integration checkout; build/type tasks restored their matching Turbo cache outputs. All four integrated public recovery tests passed in 26.0 seconds. The worker's corrected-source 39-test suite and cold/restored-build regression remain the full-suite evidence; unchanged dependency/release assembly did not warrant another archive build. The earlier #11 archive result does not claim packaged recovery verification.

Screenshots were preserved under `/Users/christian/.codex/visualizations/2026/10/23/01a168e0-63f5-7a43-b2ad-53a95503bf89/owner-recovery/` before worktree cleanup. The integrator also inspected the mobile recovery instructions without clipping. These remain developer QA rather than #40 acceptance.
