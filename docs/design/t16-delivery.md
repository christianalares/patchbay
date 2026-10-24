# T16 — OAuth app guidance and agent prompts

Implements [#25](https://github.com/christianalares/patchbay/issues/25) against
fixed baseline `9ac18311d217262c0edebac145b8be52772a56cb` in the exclusive managed
checkout `/Users/christian/.codex/worktrees/t16-oauth-app-setup/patchbay`.

## Authority and source

The first actual shell probe passed with `/bin/zsh`, exact cwd/Git toplevel and
HEAD, clean tracked/index/untracked state, writable checkout and pnpm 12.6.0.
Effective full access, network and approval never were used without a sandbox
override. Root owns integration, pushing, PR/tracker updates, package/old-install
upgrade checks, archival and next issue selection. This worker changes only its
assigned checkout; no linked application session or additional orchestrator was
started.

Read the complete standalone handoff, exact implement/TDD/code-review skills and
workflow/tests/mocking references; AGENTS, glossary, architecture/dashboard/data
access/code style/workflow/tracker/domain guides; implementation handoff,
accepted interview outcomes, D4–D8 and relevant ADRs, integrated T14/T15 source,
README and delivery evidence. Fresh live parent #1 and #25 bodies/comments and
native blockers were fetched independently. At review preparation #25 was OPEN
with one root progress comment; #1 was OPEN with 18 comments; #24/#7 were CLOSED.

Frozen install passed with 507 reused packages. Inspected the installed public
`@modelcontextprotocol/client@2.3.1` `registerClient` signature and implementation:
it performs one request but does not enforce the selected returned client method.
The existing explicit D5 DCR profile remains selected, despite SDK/spec deprecation;
no CIMD or alternate OAuth engine was introduced. Checked the official
[MCP authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).
No actual external provider account or consent was needed or claimed.

## Delivered behavior and boundaries

A strict public setup projection enables an Owner to preview the exact stable
callback before registering an app or supplying client credentials. Preview
validates the app/issuer/endpoints/network/resource and current Connection
revision, without app registration, authorization or persistence. Callback
computation is shared with the existing lifecycle and uses the configured
canonical origin plus exact issuer/appId, preserving T15 callback identity.

The dashboard shows active applied setup, saved app setup preview and the last
submitted draft separately. Pending authorizations retain pinned inputs. Current
origin changes show both old and current callbacks with explicit provider app
repair and fresh-authorization guidance. A failed setup preserves the previous
app/grant and keeps entered form values in the mounted TanStack Form. Sensitive
values are not placed in query caches, guidance receipts, logs or prompts.

Prompt compilation accepts only explicitly public fields, including public
client ID, current callback/origin, exact issuer/app/resource/method and scopes.
It cannot accept a credential record, arbitrary object path, environment/file
reference or executable template. Structured prerequisites/steps retain unique
stable IDs, at most 32 combined and 2,000 characters each, with optional labelled
HTTPS docs and four allowlisted value references. Provider prose renders escaped
text and becomes delimited untrusted JSON in copied/printed prompts. Supplied
labels do not establish official provenance or permission to execute, message,
provision apps, log in or consent.

Current custom setups report Owner-local origin with unavailable catalog
revision/digest explicitly. Full Provider Catalog ingestion and catalog update
application remain #26/#27; required provider recipes and real provider/client/
platform/Owner checks retain their own issues. A fixture cannot establish account
eligibility, Google app publishing/verification or durable consent.

Explicit supported MCP registration still happens only on Save, after exact
metadata/resource/endpoint/method approval, through the public SDK with bounded
network and no retry. Returned client-method substitution now fails safely.
Denied/malformed/lost registration preserves the prior complete saved setup.
OpenAPI uses operator app registration; no automatic Google registration is
invented. Working grants survive failed replacement, and same-definition
Connections keep independent requested scopes and credentials.

[README grammar](../../README.md#oauth-app-guidance-and-agent-prompts) records
`connection oauth-guidance` / `oauth-prompt` with authenticated online `--url` or
private `--profile`, non-secret stdin previews and structured output. Without
stdin, prompt selects applied setup when available, otherwise saved preview;
`--saved-setup` explicitly selects saved instructions. GET/POST
`/api/management/v1/connections/:id/oauth/guidance` adapt the same Owner service.
Existing primitives, registered queries/mutations and the current form are reused;
no new generated primitive was needed.

## Public TDD and failures

All tests use built running temporary durable installations, public Owner
management/browser/CLI/consumer MCP seams and controlled issuer/resource traffic.
No private DB-row assertions, internal service mocks or production-only test hooks
were introduced. Browser copy is a real permitted clipboard write/read and equals
the structured guide's prompt; local-online and remote-profile CLI text matches
its structured public guide exactly.

Genuine sequential RED → GREEN evidence is retained under `/tmp/patchbay-t16-`:

| Cycle | Actual RED | Actual GREEN |
| --- | --- | --- |
| 1 | Draft-guidance operation returned 400 | `green1.log`: 1/1, 5.0s |
| 2 | CLI rejected the new guidance command | `green2.log`: 1/1, 6.6s |
| 3 | Browser preview button absent | `green3.log`: 1/1, 6.5s |
| 4 | Exact app/issuer/resource binding absent from public guide | `green4.log`: 1/1, 5.0s |
| 5 | Applied MCP resource was incorrectly null | `green5b.log`: 1/1, 6.2s |
| 6 | DCR accepted returned method substitution | `green6.log`: 1/1, 5.0s |
| 7 | Saved app instructions lacked the unapplied-preview cue | `green7.log`: 1/1, 5.0s |
| 8 | Expanded modal scrolled horizontally by 75px | `green8.log`: browser plus corrected OpenAPI case 2/2, 11.0s |

Preserved incidental failures are not reclassified as intended REDs:
`build3.log` failed from an overly broad import text replacement; `build3b.log`
corrected it. `green5.log` reached the intended safe callback failure but expected
400 instead of the established 503; corrected `green5b.log` passes the original
working consumer call and secret-boundary assertions. `focused1.log` completed
9 passed / 1 failed in 52.9s because the new OpenAPI create fixture omitted the
existing required `protocolVersion`; production validation was preserved and the
corrected case passes in `green8.log`. `format1.log` exposed new control-regex and
array-key errors; subsequent formatting/style corrections pass. An initial
screenshot read ran after Playwright had cleaned its previous output; no visual
inspection was claimed from that missing file.

The original bad desktop/mobile captures are retained at
`/tmp/patchbay-t16-failed-qa-{desktop,mobile}.png`. Their actual clipping motivated
the dialog-specific width check and min-width fix. Selected final tracked QA is
copied from the browser test's actual `testInfo.outputPath` output and visually
inspected. Final images/checks and independent reports are recorded below.

## Checkpoint verification

Before independent review: `pnpm typecheck` passed 9/9 (2 cached), 3.728s;
`pnpm lint` passed 5/5 (1 cached), 256ms; `pnpm build` passed 5/5 (4 cached),
223ms. Logs: `typecheck2.log`, `lint1.log`, `build-checkpoint.log`. Biome's one
optional-chain warning and two template-literal infos predate this issue.
`pnpm format` passes after correcting the new findings.

`focused-checkpoint.log` passes all 10 public guidance cases in 52.8s.
`affected-checkpoint2.log` passes the enhanced browser/clipboard/documentation
and applied-versus-saved CLI selection cases 2/2 in 13.2s. Later naming-only
cleanup passed typecheck 9/9 (6 cached), 2.773s; lint 5/5 (3 cached), 177ms;
build 5/5 (4 cached), 225ms (`*-checkpoint.log`, `build-checkpoint2.log`).
README/delivery content, Markdown structure and 31 local links/anchors passed;
`git diff --check` passed.

Selected hydrated QA from `affected-checkpoint2.log` at 1280×720 and 390×844:
[desktop](artifacts/t16-oauth-guidance-desktop.png) and
[mobile](artifacts/t16-oauth-guidance-mobile.png). The modal itself has no
horizontal overflow, callback/issuer/resource wrap, and content scrolls vertically.
The browser test also checks escaped malicious markup, zero external documentation
requests, safe link attributes, actual copy equality, failed input and inert script
markers. These are developer QA, not Owner acceptance.

Independent review reports, the complete post-review root test/cache gate and
exact ordered commit handoff follow below.
