# Vercel Connection review

Baseline: `21ea1b3c29b62aaa8d2f4aba005b78be9a46302f`.
Implementation: `b127bb5`, corrected by `6373ce0`.
The reviewers independently inspected the committed source and relevant rules.
Execution results below were supplied by root; reviewers did not rerun checks.

## Standards

The initial review found no documented violations or actionable smells. It
confirmed the existing catalog/OpenAPI boundary, separate Connection credentials,
shared authorization and public Owner/consumer test seam. The additional form
check provides early feedback while the shared services retain authority.

Final report after inspecting `b127bb5...6373ce0`:

> CLEAR. Inspected `b127bb5...6373ce0`; no documented standards violations or actionable smells found.
>
> The union schema uses the supported JSON Schema profile, retains object-specific constraints, and preserves additive provider data. Array/null coverage extends the existing public test seam.
>
> I did not rerun checks; the passing Vercel tests, typecheck and lint are supplied evidence.

## Spec

The initial review found one P2: `GET /v10/projects` accepted only a paginated
object, while Vercel also documents a top-level array and null. A controlled
array reproduced rejection. Commit `6373ce0` accepts all three response shapes
and tests object, array and null through the existing consumer seam.

Final report:

> CLEAR. Inspected `b127bb5...6373ce0`: the schema now accepts documented object, array, and null project responses, with fixtures covering each. The original finding is resolved; no new Spec findings.
>
> Execution evidence supplied by you: Vercel tests 2/2, typecheck 9, lint 5 passed. I did not rerun checks independently.

Final findings: Standards 0; Spec 0. The original Spec finding is resolved.

## Test-fixture follow-up

After the full suite at `a803c9d`, both reviewers inspected the test-only delta
`a803c9d...344524a` directly. Root supplied the repeated repaired-case result
(6/6), typecheck and lint; reviewers did not edit or rerun checks.

Standards:

> CLEAR. Inspected `a803c9d...344524a` and surrounding harness/test code; no documented standards violations or actionable smells found.
>
> The changes preserve public-interface verification, keep individual deadlines intact, and give the storage-fault helper a concrete allowance while preserving its default behavior. The added resource assertion strengthens the intended persistence boundary.

Spec:

> CLEAR. Inspected `a803c9d...344524a`: the fixed 16 KiB allowance preserves the real OS write fault and other callers' defaults. The added assertion catches premature use of the rotated credential; restart, replay, and control assertions remain intact. The Connection test changes only its aggregate timeout.
>
> No new Spec findings.

The three other helper-caller regressions subsequently passed (3/3), as did
the separate build-cache check. Final findings remain Standards 0 and Spec 0.
