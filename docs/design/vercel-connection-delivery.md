# Vercel Connection delivery

The Owner approved a built-in Vercel API-token integration in chat on 2026-10-30,
including installation on the existing service at port 7331. This extends the
catalog covered by [#26](https://github.com/christianalares/patchbay/issues/26)
within the [v1 specification](https://github.com/christianalares/patchbay/issues/1).
No issue is closed by this work. Starting commit:
`21ea1b3c29b62aaa8d2f4aba005b78be9a46302f`.

## Approved scope and behavior

Offer Vercel as a reusable bundled Provider Definition using the existing OpenAPI
and Bearer-token profiles. Keep credentials separate per Connection and enforce
live Access Group permissions through the shared services. No personal Vercel
Connection or token is created for the Owner.

The release owns a bounded projection of these documented operations:

| Tool | Request |
| --- | --- |
| List projects | `GET /v10/projects` |
| List deployments | `GET /v7/deployments` |
| Inspect deployment | `GET /v13/deployments/{idOrUrl}` |
| Read build logs | `GET /v3/deployments/{idOrUrl}/events` |
| Cancel deployment | `PATCH /v12/deployments/{id}/cancel` |
| Redeploy existing deployment | `POST /v13/deployments` |

Every operation accepts the documented optional `teamId` query argument. Token
permissions establish actual access; neither a Connection label nor a caller's
team selection restricts a broad token. Access Groups select complete tools,
not individual project/team arguments. Separate intended sources should use
separate provider-scoped tokens and Connections.

Build logs require a positive bounded limit, `follow=0`, `delimiter=0` and
`builds=1`, selecting a JSON snapshot instead of a stream. Pagination and
polling are explicit. Redeploy requires `deploymentId` and project `name`,
inherits the original settings and allows only the optional `staging` or
`production` target. Omitted target uses Vercel's documented preview default;
production can assign production aliases. No automatic request retry is added.
New-project deployment, file uploads, environment-variable overrides and runtime
log streaming are outside this projection. Partial response schemas preserve
additive provider data within the existing transport bounds.

The dashboard removes the obsolete unavailable Vercel card and presents API tools
with the existing bundled logo. Setup displays token-creation prerequisites for
OpenAPI apps as well as MCP apps. Static-token forms reject empty input before
review, retain the entered name, and explain that provider token permissions
determine available resources. OAuth and no-auth setups retain their existing
credential behavior. These changes also clarify Trigger.dev setup.

## Authentication decision and primary sources

Vercel's [official MCP](https://vercel.com/docs/agent-resources/vercel-mcp)
supports browser OAuth but requires reviewed and approved clients. The Owner
selected the immediately usable API-token route after discussing that external
approval requirement. No MCP client registration or approval request is made.

Create a token in Personal Account → Settings → Tokens, scope it to the intended
team where possible, choose expiration, and copy its one-time displayed value
into Patchbay's Integration token field without a Bearer prefix. See
[token settings](https://vercel.com/account/settings/tokens) and the
[official token guide](https://vercel.com/kb/guide/how-do-i-use-a-vercel-api-access-token).

The definition links the official reference for each operation. The checked
references include [projects](https://vercel.com/docs/rest-api/projects/retrieve-a-list-of-projects),
[deployments](https://vercel.com/docs/rest-api/deployments/list-deployments),
[deployment details](https://vercel.com/docs/rest-api/deployments/get-a-deployment-by-id-or-url),
[build logs](https://vercel.com/docs/rest-api/deployments/get-deployment-events),
[cancellation](https://vercel.com/docs/rest-api/deployments/cancel-a-deployment), and
[redeployment](https://vercel.com/docs/rest-api/deployments/create-a-new-deployment).
Endpoint-specific current references take precedence over older examples of
`/v6/deployments` in the general token guide.

## Verification

The public test forks the actual bundled definition and changes only its base
URL and OpenAPI server to a controlled upstream. Normal Owner management and
consumer enrollment exercise all six requests, query encoding, JSON log arrays,
redeploy body forwarding, independent credentials and live grant removal.
Missing deployment identity, environment overrides and log streaming are
rejected before dispatch. Setup makes zero upstream requests.
Projects accept all documented top-level response alternatives: paginated object,
flat array and null. A Spec review found the original object-only constraint;
the controlled array response reproduced its rejection before the schema fix.

The browser test creates a Connection in a temporary installation through the
ordinary built-in setup, checks visible token instructions and empty-token
feedback, retains failed input, and confirms saved metadata excludes the secret.
Theme/mobile/logo checks include Vercel and retain Trigger.dev coverage.

Initial expected failures were the missing bundled definition and the obsolete
unavailable card. A test expectation was corrected for Patchbay's existing MCP
`result` envelope around JSON arrays. Typechecking caught an explicitly undefined
optional TanStack Form validators prop; the installed API accepts an empty object.
Production behavior was not changed to satisfy either test/type correction.

Build, typecheck (9 tasks) and lint (5 tasks) pass. The initial focused Vercel and
dashboard run passed 5/5; the same run in the original working checkout passed
5/5 alongside its existing dashboard changes. After the projects response fix,
both Vercel cases pass (2/2), typecheck and lint pass again. The final reviews,
full-suite outcome and installation evidence are recorded below.

[Standards and Spec reviews](reviews/vercel-connection-review.md) finish clear
after the response-schema fix. Reviewers inspected the actual diff and relevant
rules; root supplied execution results.

The single full `pnpm test` run at `a803c9d` (production source `6373ce0`)
finished with **529 passed, 9 skipped and 2 failed in 52.1 minutes**. This is
not a passing full-suite result. Both failures and the complete log are retained:

- The persisted-password/installation-lock case exceeded its enclosing
  30-second budget at the third server readiness observation. Commit `344524a`
  gives this multi-command/restart case 90 seconds overall, retaining each
  five-second command/readiness deadline and every assertion.
- The OAuth rotated-credential disk-fault case allowed the credential commit,
  then failed a later observation write. Its allowance grew with startup catalog
  writes. `344524a` supplies a fixed 16 KiB post-startup allowance for this case,
  preserving other callers' defaults and the real OS write limit. An additional
  pre-restart assertion rejects any premature resource use of the rotated token.
  Existing reconnect, no-replay and independent-control assertions remain.

At `344524a`, the two repaired cases pass three times each (6/6). All three
other `startupWriteLimit` callers pass (3/3: reset, catalog publication and
recovery). Typecheck (9 tasks), lint (5 tasks) and the separate
`pnpm test:build-cache` check pass. The latter checks both a cold build and a
fresh frozen installation restoring every build from cache. The full suite
was not repeated after these test-only corrections. Application code remains
`6373ce0`; the original checkout also passes typecheck and lint with the exact
Vercel changes and fixture corrections alongside its unrelated existing work.

## Installed service

The built-in integration is running on the existing native service at port
7331. A frozen source snapshot was assembled separately with `pnpm release`;
the packaged Vercel/dashboard checks pass 5/5. All 1,241 package symlinks remain
inside the package. Compared with the previous installed package, CLI, server
runtime, contracts and utilities are byte-identical; the service changes are
the catalog seed and new Vercel definition, plus the expected dashboard build.

The service was stopped, its data copied privately, the previous package
retained, and the new package started through the native service commands.
Installation ID `848fedaf-c07d-4b09-a590-a9ec625158fa`, creation time and service
configuration are unchanged. Local and advertised HTTPS readiness pass. The
authenticated Owner dashboard shows the bundled Vercel API-tools setup and
visible token instructions, with 12 existing Connections and one Access Group.
No personal Vercel Connection or real provider operation was created/executed.

Build/test logs, original failure contexts, installation receipts, rollback
package, source snapshot and live screenshot are retained in the original
checkout's ignored directory
`release/evidence/vercel-runtime-2026-10-30T17-44-21-789Z/`.
The stopped data snapshot is private (mode 0700) at
`/Users/christian/.patchbay-upgrade-snapshots/vercel-runtime-2026-10-30T17-44-21-789Z`.
The canonical archive matching the installed package has SHA-256
`6cc0ff5dac0fa723cd2c32ed2a4f71314b98262ef6f7386fad757f6f8e44c1dd`.

Controlled provider fixtures verify requests and authorization boundaries;
they do not establish real Vercel account acceptance. No Vercel credential was
requested or used, and no OAuth approval application was submitted.
