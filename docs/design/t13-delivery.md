# T13 remote administration delivery

Issue: [#22 — T13 — Administer an instance with a remote CLI](https://github.com/christianalares/patchbay/issues/22). Fixed starting point: `062d74c37ce9891213d3e518fc1cedc956c77e55`. The live parent, issue/comments, closed native blocker #13, glossary, delivery workflow, applicable guides, D2/ADR 0013 and D7/ADR 0018 were read before implementation. The selected public seam remains a running temporary installation, controlled upstream services, and public browser/CLI/HTTP journeys. The worker uses only its isolated checkout; the integrator owns tracker, PR, push and integration changes.

## Delivered behavior

Settings → CLI access issues a named, separately revocable Management Credential after current-password proof. The complete token is shown once; list/revoke operations expose non-secret metadata. Tokens carry a random public ID and 32 random secret bytes, with a purpose/installation/ID-bound SHA-256 digest, constant-time verification, current Owner ID/generation/epoch, absolute 1–90 day expiry (default 30), revocation and last-used metadata. A generated Drizzle migration adds durable credential storage.

The Hono management adapter accepts exclusive Bearer authority or the existing protected browser session. Cookie-plus-Bearer ambiguity is denied. Shared services recheck durable authority; browser setup/auth/Start boundaries remain browser-only. All current Connection CRUD/probe operations use the same services through online CLI profiles and HTTP. Existing password-authenticated stopped-local commands remain available.

`auth login` uses a hidden prompt or explicit token stdin, validates against the exact canonical origin and installation ID, then saves a private target-bound profile in separate CLI storage. Profile directories/files require owned 0700/0600 storage, regular unlinked files and no final path symlinks. `--cli-dir` isolates state; environment-token use requires an explicit target and no profile. Public installation identity is checked before saved-token transmission; target overrides, authenticated redirects and invalid TLS are refused. Non-loopback HTTP requires explicit enrollment-scoped opt-in. Logout revokes remotely and erases locally; outages erase locally and report unconfirmed revocation.

CLI `credential create/list/revoke` and `owner change/logout-all` match Settings. Sensitive operations require current-password proof on that request. Explicit CLI issuance delivers the one-time token only to a terminal or a new private output file; ordinary JSON excludes it. Owner credential changes atomically advance generation and invalidate all Owner sessions, credentials and bootstrap state, including the caller. Browser logout-all leaves Management Credentials valid. Stopped-local recovery applies complete Owner invalidation while preserving Connection identity/configuration/credentials and installation identity/epoch.

## TDD and focused evidence

Each new public behavior began with a failing public test before its implementation:

- Credential issue/online Connection operation: 404 at absent issuance → GREEN, 1 test 3.3s. The first probe assertion was corrected to the already documented tool-discovery response shape; the earlier missing-endpoint RED remains the feature signal.
- Target-bound profile/all six Connection operations: absent `auth login` returned `COMMAND_INVALID` → GREEN, 1 test 7.8s. Inspect expectation was corrected to include its documented tools field.
- Token alone cannot issue/change authority: 400 for absent password elevation → 403 after explicit request-proof handling; 1 test 3.1s.
- Settings issuance/retained failed input/one-time display/revoke/Owner change: missing Settings link →GREEN, 1 test 5.4s.
- CLI Settings parity/private one-time output: absent credential command →GREEN, 1 test 7.7s.
- Malformed management JSON: 503 →400 `INPUT_INVALID`, no mutation; final focused result follows below.

Supplemental public checks passed all 8 auth/Connection/recovery tests in 34.3s, and 5 target/storage tests in 28.2s. These include two real temporary installations, separate profiles/tokens, wrong-purpose/tampered/unknown/revoked authority, absolute expiry using the existing external process clock, restart continuity, independent revoke, logout-all token continuity, concurrent credential-change single winner, durable shared password throttling, and recovery invalidating two credentials/session while the saved upstream Connection credential still probes successfully. Supplemental checks that began GREEN are verification, not claimed additional RED cycles.

Build, strict typecheck and lint passed before committed review. Final focused/full checks, review reports, UI inspection and packaged-artifact evidence are recorded below when complete.

## Boundaries

Consumer OAuth/MCP authority, Access Groups, backup restore and native service control remain their published slices. Wrong-purpose strings and cross-installation Management Credentials are exercised here; actual future consumer tokens and fresh-epoch restore receive cross-feature regressions when those features exist. No private database assertions, mocked internal services, real provider/client acceptance, cloud deployment, publication or human Owner UX acceptance is claimed. Recovery remains local; #33 is not simulated as successful native control.


## Pre-review checkpoint verification

The focused public suite passed **16/16 in 1.3m**, including the corrected malformed-JSON outcome and explicit invalid-TLS no-HTTP-request observation. `pnpm build`, `pnpm typecheck` and `pnpm lint` passed; `git diff --check` passed. Selected [desktop](artifacts/t13-settings-desktop.png) and [mobile](artifacts/t13-settings-mobile.png) Settings screenshots were deliberately copied from ignored Playwright output and inspected by the worker: labels, forms, credential metadata/actions and narrow-screen wrapping are readable without horizontal clipping. Ordinary runs write only `testInfo.outputPath` screenshots. These are automated developer QA, not #40 Owner acceptance.

## Initial Standards report (checkpoint e496079)

Standards review: actual tool access verified in `/Users/christian/.codex/worktrees/t13-remote-cli/patchbay`. Baseline `062d74c37ce9891213d3e518fc1cedc956c77e55` and checkpoint `e49607994e761f95b916126fe6721fb21f1c1ce1` resolve; the committed diff contains 42 files. Reviewed the checkpoint, excluding the subsequently added screenshot wait.

**Documented breaches**

1. `apps/cli/src/management-client.ts:96,120,135,175` and `apps/server/src/components/forms/management-credential-form.tsx:73` use multiline expression-bodied arrows, for example:
   ```ts
   await tryCatch(() =>
     open(path, constants.O_RDONLY | constants.O_NOFOLLOW),
   );
   ```
   `docs/agents/code-style.md`, Readability, requires explicit blocks and return statements for multiline arrow return expressions. Convert the four callbacks and the form’s `onChange` accordingly.

2. `apps/cli/src/credential-command.ts:67` transforms an unnamed awaited result:
   ```ts
   days: Number((await prompt("Expiry in days [30]: ")) || "30"),
   ```
   The same readability rule requires named awaited intermediates before transformation. Related occurrences in the new tests include `management-targets.spec.ts:51–52,153,241,275,280,287,293,318,383` and `management.spec.ts:660,717,777`: nested login/issuance calls, `JSON.parse((await …).stderr)`, and `(await readFile(…)).trim()`. Name results before consuming them.

**Heuristics**

- Possible **Duplicated Code**: `management-client.ts:250–260,328–338` repeats saved-profile URL validation:
   ```ts
   flags.url &&
   canonicalOrigin(flags.url, saved.allowInsecureHttp) !== saved.origin
   ```
   Consider one checked-profile loader used by ordinary commands and logout.
- Possible **Mysterious Name**: `auth-command.ts:31–33` reads a Management Credential through `passwordFromStdin()`. A shared secret-input name would communicate both existing password callers and this token caller accurately; its password-specific overflow message should likewise reflect the caller.

Generated files and prescribed adapter/registry repetition were excluded from smell findings. No further non-tooling standards findings.

**Total: 2 documented breach groups; 2 heuristic findings.**

## Initial Spec report (checkpoint e496079)

**Zero confirmed findings** against `062d74c…e496079` for live #22, parent #1 and D2/ADR 0013/D7. Native blocker #13 is closed.

- **Missing or partial requirements:** None identified within this slice. All six Connection operations share dashboard services; credential issuance, revocation, Owner changes and logout-all follow their allocated contracts.
- **Scope creep:** None identified. Owner Settings effects were explicitly allocated to #22 by prior delivery records.
- **Incorrect implementations:** None confirmed. Source checks establish current Owner/generation/epoch validation, per-request password proof with durable throttling and commit-time rechecks, target-bound profiles, redirect/TLS protections and local recovery scope.

Independently ran four public tests: all six remote Connection operations, concurrent Owner changes, replacement-installation/redirect safeguards, and private profile permissions/symlink/hardlink rejection. **4/4 passed in 20.4s.** Committed diff whitespace check passed.

Review remains pinned to `e496079`; subsequent screenshot synchronization/artifact changes are outside this checkpoint. Future consumer authority, actual restore and native service behavior remain their separate slices.

**Spec: 0 findings.**

## Review corrections

The documented callback and named-await rules are applied throughout the new source/tests. The stdin reader is named `secretFromStdin` and reports a generic bounded-secret input error for its password/token callers. `checkedProfile` owns origin/binding checks shared by normal commands and logout. These changes preserve existing public behavior. The Owner change explanation now distinguishes browser sessions from Management Credentials precisely.

The desktop capture initially measured while a ClientOnly form was hydrating; the browser test now waits for its replacement-password control before full-page capture. The selected desktop artifact is complete at 1280×1278; mobile is 390×1466. A focused browser rerun passed 1/1 in 5.4s and the worker inspected the refreshed full desktop image. A separate actual PTY public smoke check passed: `auth login` enrolled a private 0600 profile through its hidden terminal prompt without echoing the generated credential. No real user secrets were used or printed.

The interim 16-test focused rerun after the first corrections passed in 1.3m; final named-await corrections are additionally covered by the final suite below. Strict typecheck and lint passed after the complete readability changes. Same-axis follow-up results and final checks follow separately.

## Standards follow-up (2595841)

Standards follow-up: actual checkout, clean status and committed HEAD `2595841d19033bb5098bedf8d7ccaf633b3963fd` verified. Reviewed `e496079...2595841` against the original baseline and repository rules.

Both documented breach groups are resolved: multiline arrows now have explicit blocks, and awaited values are named before transformation or assertion. Both heuristics are resolved through `checkedProfile()` and the shared `secretFromStdin()` name/message.

The additional Settings wording and screenshot readiness assertion introduce no standards concern. `git diff --check` passed. No further actionable findings in this delta; no redundant test suite run.

**Standards: 0 remaining documented breaches; 0 remaining heuristic findings.**

## Spec follow-up (2595841)

**Zero findings** for committed delta `e496079…2595841`; the original baseline remains `062d74c`. Verified HEAD and clean checkout.

`checkedProfile` preserves exact-origin matching, saved HTTP opt-in and validation before authenticated requests for both ordinary commands and logout. Logout still erases locally after an attempted remote revocation and reports unconfirmed revocation on failure. The `secretFromStdin` rename preserves bounded input and newline handling across token enrollment, setup and recovery.

Named intermediates and explicit arrow bodies preserve public-test actions, assertions and ordering. The screenshot wait and clarified Owner-change text introduce no specification conflict or scope expansion.

`git diff --check` passed. No additional runtime suite was run during this follow-up; the worker’s focused checks and final suite remain separate evidence.

**Spec: 0 initial findings; 0 delta findings.**

## Verification before the final CLI guidance correction

After the complete review corrections, five focused public cases passed **5/5 in 32.9s**: two-installation target isolation, outage logout, all online Connection operations, Settings and CLI Settings parity. The final frozen install passed in 972ms on Node 24.21.0 / pnpm 12.6.0. Application source is fixed at `2595841d19033bb5098bedf8d7ccaf633b3963fd`; subsequent delivery-record/artifact commits do not alter it.

### Inherited negative assertion exposed by the full run

The first full run exposed an inherited T4 assertion: its protected Connection probe supplied both the browser cookie and a consumer-looking Bearer string and expected 403, reflecting the pre-T13 browser-only mutation adapter. D2 requires ambiguous cookie-plus-Bearer management authority to be rejected, and the new adapter returns 401 `UNAUTHORIZED`; the test still observed no upstream traffic. The assertion is corrected to that settled contract and names the ambiguous-authority response explicitly. This changes only a test, preserving the reviewed application behavior. The failed run is retained as evidence rather than counted as a successful full check; the corrected final full result follows below.

### Standards acceptance follow-up (088fb97)

Standards follow-up: verified clean HEAD `088fb97b4bb4891dfea17da5d38fd893877ad900` and reviewed `2595841...088fb97`.

The updated test uses a precise response name, names the awaited JSON result, checks the structured denial code and preserves the no-upstream-traffic assertion. The delivery record clearly distinguishes the failed full run from pending successful verification. Application source is unchanged.

**Standards: 0 additional documented breaches; 0 additional heuristic findings.** No redundant tests run.

### Spec acceptance follow-up (088fb97)

**Zero findings** for committed delta `2595841…088fb97`; verified HEAD and clean checkout.

The inherited assertion update is consistent with D2: “Uniform 401 for invalid token, ambiguous auth rejected; no mutation.” The request carries the logged-in browser cookie plus a Bearer value, so `401 UNAUTHORIZED` correctly rejects ambiguous authority.

The test retains the zero-upstream-traffic assertion and adds an explicit error-code check. Foreign-Origin and missing-browser-proof cases still require 403. Application source is unchanged.

`git diff --check` passed. No suite was repeated during this review.

**Spec: 0 outstanding findings.**


The first full application run finished **69 passed / 1 failed in 5.9m** (356.981s), solely the obsolete ambiguous-authority assertion described above. After its reviewed correction, the final `pnpm test` passed **70/70 application tests in 5.9m** (355.883s), followed by **1/1 cold/restored-build regression in 25.385s**. That regression independently reported 5 cold build misses/public Owner success, then 5 restored build hits/public Owner success after a fresh frozen install. No cases were skipped.

Final `pnpm typecheck` passed 9 tasks (8 cache hits), `pnpm lint` passed 5 tasks (4 hits), and `pnpm build` passed all 5 tasks (4 cache hits and a fresh CLI compile). The complete final suite includes the unchanged installation/key/publication/cancellation, Owner/browser/Start boundary and stopped-local recovery regressions alongside the 16 new T13 cases. Selected QA screenshots were refreshed deliberately from this final run, after the complete reviewed Owner wording; ordinary test runs left tracked captures untouched.

## Earlier packaged verification (superseded by the CLI guidance correction)

`pnpm release` passed once on the reviewed application source, using pnpm's existing production deployment and relocatable launcher. The first extraction checker had an invalid assumption that the archive would contain one top-level filesystem entry: macOS `tar` also supplies an AppleDouble metadata sidecar. That check stopped before CLI behavior. The checker was corrected to select the exact named release directory; the unchanged archive was extracted outside the repository and verified successfully. This is excluded harness evidence, not a product failure or a second assembly.

The final extracted archive passed:

- All **1163 symbolic links** resolve inside the extracted release root.
- Both packaged application dependency trees include the schema worker, and the packaged launcher exposes the new command help.
- **3/3 public tests in 20.6s** using `PATCHBAY_TEST_CLI` pointed exclusively at the extracted CLI: profile enrollment and all six Connection operations with actual schema discovery; credential private-file issuance/list/revoke and Owner CLI change/logout-all parity; token restart continuity and absolute expiry. The CLI starts the extracted server runtime and actual packaged native SQLite/SDK dependencies. The archive requires the supported external Node runtime; it does not bundle Node.

**Historical artifact fingerprint; not final delivery.** The archive at this path is replaced after the correction below: `release/patchbay-0.1.0-darwin-arm64.tar.gz` in the worker checkout, **253,398,356 bytes**. SHA-256: `6a6fe5d5abcf18f92c9784c65fa8a5c6a561414a238eec0ef1580754ff9af212`. The application source is `2595841d19033bb5098bedf8d7ccaf633b3963fd`; subsequent changes are the reviewed inherited-test correction, delivery evidence and selected QA captures. Tested host: Node 24.21.0, pnpm 12.6.0, macOS arm64. No archive publication, other-platform runtime result or release acceptance is implied. The integrator must copy this exact ignored artifact before worktree cleanup.

The worker inspected the final full-page desktop/mobile captures again after refreshing them from the final suite. The complete forms, status/actions and current Owner wording fit without horizontal clipping. The final documentation check passed 2 changed Markdown files/18 relative links and anchors; `git diff --check` passed. No implementation, tracker, PR, primary-checkout, push or publication actions are delegated to reviewers. The worker performed no tracker mutation or push; the integrator owns integration, readiness/closure and the next eligible task.


## Final audit correction: password step-up CLI guidance

A final worker audit found that the HTTP client mapped every 401 to invalid-token/re-enrollment guidance, including `INVALID_CREDENTIALS` from a wrong current-password proof on an otherwise authenticated issuance request. This was a misleading recovery instruction; authentication and denial behavior were correct. The existing public CLI parity journey gained a failing assertion: the server returned `INVALID_CREDENTIALS`, but its CLI message said to enroll again instead of retrying the current Owner password.

The client now selects a fixed safe password-retry message for that code, while invalid/revoked authority keeps credential re-enrollment guidance. The message makes no promise that a credential remains valid after concurrent authority changes. The public regression also verifies that failed issuance removes its empty output file and successful later operations work, and that revoked authority still advises enrollment. It uses no private database seam. The RED failed at the misleading message; after the correction, this complete CLI parity journey passed 1/1 in 8.3s. Typecheck, lint and build passed before its committed follow-up review.

The earlier 70-test/cache pass and earlier extracted artifact above remain historical evidence for application 2595841. The corrected source receives a fresh full suite and newly assembled/extracted artifact below; the earlier SHA-256 is not the final delivery fingerprint.

### Standards guidance-correction follow-up (3a0707c)

Standards follow-up: verified clean HEAD `3a0707c51464032084490fee8b5edee1ce2137d0` and reviewed `fdb04f57...3a0707c`.

The client validates the failure envelope/code and selects static, safe guidance in one owning layer. Added public assertions cover password guidance, secret omission, failed-output cleanup and revoked-token guidance. The delivery record marks earlier verification and artifacts as superseded.

`git diff --check` passed. No redundant tests run.

**Standards: 0 additional documented breaches; 0 additional heuristic findings.**

### Spec guidance-correction follow-up (3a0707c)

**Zero findings** for committed delta `fdb04f5…3a0707c`; verified HEAD and clean checkout against live #22.

The change correctly distinguishes failed current-password proof (`401 INVALID_CREDENTIALS`) from invalid Management Credential authority. Password failures now guide a retry; other 401 responses retain re-enrollment guidance. Server authentication, revocation and permission checks are unchanged.

The public test additionally verifies structured codes, safe guidance, password omission, failed-output-file cleanup, subsequent successful issuance and revoked-token guidance. No requirement is weakened or scope expanded.

`git diff --check` passed. This was a source/test review; final full-suite and rebuilt-artifact evidence remain pending separately.

**Spec: 0 outstanding findings.**

## Final verification on 3a0707c

After the password-guidance correction and both zero-finding same-axis follow-ups, `pnpm test` passed **70/70 application tests in 5.9m** (356.234s) plus **1/1 cold/fresh-install restored-build regression in 25.500s**, with no skips. The regression reported 5 cold build misses/public Owner success, then 5 restored build hits/public Owner success after a fresh frozen install. This final run includes the wrong-password guidance/output-cleanup regression in the existing CLI parity journey and all inherited boundary/recovery cases.

`pnpm typecheck`, `pnpm lint` and `pnpm build` passed before the committed review. Application source is now fixed at `3a0707c51464032084490fee8b5edee1ce2137d0`. The CLI-only guidance correction leaves the inspected Settings implementation/captures unchanged; selected artifacts depict the final dashboard source. Final rebuilt/extracted artifact metadata follows below and supersedes the earlier artifact fingerprint.

## Final rebuilt artifact for integration

After the final source check above, `pnpm release` passed and the replacement archive was extracted outside the repository. All **1163 links** remained inside the named release root; both schema workers and the packaged launcher's management help passed inspection. The final extracted CLI/server passed **3/3 public tests in 20.9s**, including all six Connection operations, restart/absolute expiry, one-time credential issuance/list/revoke and Owner change/logout-all, and the new wrong-current-password guidance/output-cleanup assertion. These tests point `PATCHBAY_TEST_CLI` at the extracted entry point and exercise its packaged runtime/dependencies.

**Final retained artifact:** `release/patchbay-0.1.0-darwin-arm64.tar.gz`, **253,402,645 bytes**. **SHA-256:** `9b9e0582aa5812484f2dd5820de6f03bca552093d4b4c47e741b4169cae0bc9e`. **Final application source:** `3a0707c51464032084490fee8b5edee1ce2137d0`. This fingerprint replaces the earlier historical archive in this record. The integrator must copy this ignored file before cleanup. No source changed after the final full suite/reviews; the final evidence commit changes this delivery document only.

Final state: Standards **0 documented / 0 heuristic findings outstanding**, Spec **0 outstanding findings**. All original reports and follow-ups remain above. Meaningful RED/GREEN, final type/lint/build, 70 application tests + 1 cache regression, actual hidden-terminal enrollment, desktop/mobile QA, extracted-archive behavior, and documentation/diff checks are recorded. Future consumer, fresh-epoch restore, native lifecycle, real provider/client and human Owner acceptance remain their own issues; no such result or publication is implied. The worker performed no push, PR or tracker mutation and leaves integration/closure/successor selection to the orchestrator.

## Integration verification

The orchestrator integrated all six worker commits as `bc8e832`, `9a4d0da`, `9c38dc6`, `0b59121`, `bf96271` and `9398221`. Comparison with clean worker final `aa478f1f6931205dc20d126f6bf65388b4bd8b4f` differs only in the orchestration ledger. Application, tests and reviewed release inputs are identical.

The primary checkout passed frozen installation (302ms), cached build (5/5 hits), cached typecheck (9/9 hits), fresh root Biome inspection (122 files) and cached package lint (5/5 hits). Six selected public tests passed **6/6 in 35.6 seconds**: replacement-installation/redirect refusal, complete online Connection management, absolute expiry/restart, Owner recovery invalidating all Management Credentials while preserving Connection credentials, Settings browser behavior and CLI private issuance/Owner changes including wrong-password guidance. The initial changed-document check covered two Markdown files and 18 relative links/anchors; `git diff --check` passed. The integrator inspected both final desktop/mobile QA images, with readable complete forms and no horizontal clipping.

The final archive was preserved in the primary checkout at `release/evidence/t13-3a0707c/patchbay-0.1.0-darwin-arm64.tar.gz`; its **253,402,645 bytes** and **`9b9e0582aa5812484f2dd5820de6f03bca552093d4b4c47e741b4169cae0bc9e`** SHA-256 were verified before worker cleanup. An independent checker extracted this exact copy outside the repository, audited contained links and drove only its packaged launcher/runtime. It passed private target-bound profile enrollment, safe wrong-password guidance with rejected-output cleanup, online Connection create/inspect/edit/probe/remove, explicit private-file credential issuance, logout-all preserving both tokens, restart, and local Owner recovery invalidating both tokens while retaining Connection IDs and working upstream credentials. No Owner cookie or Management Credential reached the upstream fixture, and ordinary output omitted the known secret canaries.

The earlier `6a6fe5d5...` archive and its independent successful smoke remain historical evidence for the source before the guidance correction; they do not establish final delivery. The exact historical copy was preserved separately. The corrected final checker and final hash above establish current packaged behavior. No other-platform, real-account/client, human Owner acceptance or publication result is inferred.
