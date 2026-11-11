# Search isolation after credential rejection

Bounded regression against T7 [#16](https://github.com/christianalares/patchbay/issues/16), found during the Gmail setup journey. The fix is implemented and running locally. The user subsequently reported that the ChatGPT search retry works. This is user-reported search success and does not close complete provider/client acceptance.

## Behavior and source

A rejected Notion Connection aborted broad search before healthy Gmail tools could be returned. Even a Connection-filtered search consulted unrelated credentials while computing its cursor. Search now builds results and cursors from the granted Connections it successfully discovered. Broad search can omit a rejected credential beside healthy Connections; explicitly targeting the rejected Connection and an all-rejected search retain the actionable failure. Other errors and permission checks still propagate. The authoritative behavior is in the [tool-policy contract](tool-policy-contract.md).

Starting baseline: `b512af257858a31377a4cea366e19a38d322afa1`. The reviewed patch was committed as `ab35e32`, then rebased onto `953ea54` to include the already-landed Notion test correction. Integrated source: `a071072f3127dd5744ec9d769fe60e71987973bf`. The original and rebased patch SHA-256 are identical: `540ae54f840692274217124693b239ef23f93d310ea070effef68a98c8721f1c`.

## Verification

- Frozen dependency installation, build, typecheck and lint passed.
- The new public regression failed before the change with `CONNECTION_REAUTH_REQUIRED` at the first broad-search assertion. After the change, that regression and both existing sole-401/403 credential-replacement cases passed: **3/3**.
- The complete `tool-dispatch.spec.ts` file passed **42/42**, one worker, 5.3 minutes. This includes pagination, filtered discovery, healthy dispatch, rejected-target denial, no invocation replay, live policy changes and independent authorizations.
- Two whole-suite attempts were interrupted, not passed. The first had 8 passes and 2 interrupted cases when stopped to include the already-landed Notion fixture correction; the second had 29 passes and 2 interrupted cases when another chat started an overlapping whole run. Both subsequent cold/fresh-install cache checks passed, but their shell exit status is not evidence that the interrupted application suite passed. Local logs: `/tmp/patchbay-search-full-aborted.log` and `/tmp/patchbay-search-full.log`.
- The reviewed build was fast-forwarded into the shared checkout, rebuilt from cache, and the foreground server restarted from that checkout using the existing data directory, host, port and advertised origin. The same installation reports ready and Owner setup complete. The existing Owner browser session still works, and Gmail refresh reports three supported tools. Notion remains marked as needing new credentials.

## Independent review

Both review agents initially lacked filesystem tools, so the parent supplied the exact patch and surrounding permission/cursor behavior. These initial results were independent supplied-patch reviews, not filesystem verification. Later independent Standards and Spec reviews inspected the combined patch directly in the filesystem (`33f7068..36325db`) and found no actionable findings, closing that source-review limitation.

**Standards:** No substantiated documented-rule violations or actionable code smells. Shared-service ownership, `tryCatch`, permission checks, public-boundary tests and one authoritative contract paragraph were retained.

**Spec:** No findings in the supplied patch/context. Broad, targeted and all-rejected behavior matches the contract; other errors, permission checks and no-retry behavior remain intact.

## Combined verification and acceptance limits

The user authorized coordination and reported that ChatGPT search works ("seems to work now"). The combined frozen-source verification, its obsolete native-service test failure and passing test-only follow-up, package/upgrade checks, and final integration are recorded once in the [Owner host-access delivery record](request-scoped-owner-origin-delivery.md#verification). The complete run includes a passing search-isolation regression and tool-dispatch cases; final shared-checkout smoke also passes. No pristine monolithic full-suite pass or complete provider/client acceptance is claimed.
