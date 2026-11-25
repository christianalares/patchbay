# Slack Web API user OAuth review

Fixed baseline: `2ab9ce8ccbdff777041e54b1b209a0842f08814c` (isolated copy of
the original workspace and its preserved prerequisite edits). Review command:
`git diff 2ab9ce8ccbdff777041e54b1b209a0842f08814c...d684703`.
Two independent read-only reviewers used repository guides and the
[accepted contract](../slack-web-api-contract.md). Neither changed files or ran tests.

## Standards

No documented-standard violations found. Changes preserve shared service
enforcement, derive form validators from contracts, keep secrets server-side,
and record the changed default in the ADR and relevant guides.

One non-blocking judgment call: the callback fallback expression appeared twice
in `upstream-oauth-manager.tsx`. Commit `ac0cd7c` derives one callback for the
manifest and displayed URL. The same reviewer inspected that follow-up diff and
confirmed it resolves the concern with no further findings.

## Spec

No actionable Spec findings or scope creep found. Public PKCE, Client-ID-only
setup and secret-free exchanges match the contract and Slack's official PKCE
guide. Six GET operations and ten user scopes match the read projection.
Separate credentials, workspace isolation, refresh, failed reconnect preservation
and live policy removal match the required behavior. Browser-session and hosted
MCP alternatives remain available, preserving saved definitions.

Real manifest, consent/callback, identity/read checks and another eligible
workspace remain separate acceptance. Synthetic tests cannot establish them.
Slack's user endpoint documents RFC/MCP compatibility; no primary-source
evidence establishes that space-separated scopes are rejected. Retain the
standard serializer and verify during real consent.

Final wording-only commit `7632577` clarifies that app registration requires a
workspace that allows app creation, rather than claiming an administrator role
is always necessary.

Findings: Standards zero unresolved (one judgment call resolved); Spec zero.

## Real token-response correction

The first real Slack callback returned a successful user-only PKCE token response
with top-level `token_type: Bearer`, refresh token, expiry and comma-delimited
scopes. It omitted `authed_user`; the earlier fixture incorrectly represented
this endpoint with an explicit `user` token type. No token values were logged.

Commit `f846180` adds a separate opt-in `slack-user-rfc` response profile and
`oauth-slack-user-rfc-v1` capability, selected by provider revision 3. Both
independent reviewers inspected `96f952e..f846180` against the updated contract.
Standards: no violations or material smells. Spec: no actionable findings.
Legacy normalization remains strict, bot-marked and ambiguous RFC payloads are
rejected, and account identity is still explicitly unverified. Neither reviewer
changed files or ran tests. Real acceptance results belong in the delivery record.
