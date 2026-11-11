Five documented-standard breaches:

1. **Authorization failure is masked.** `apps/server/src/mutations/catalog.ts:117–121` converts every failed import, including HTTP 401, into `CATALOG_INCOMPATIBLE`. The router clears protected queries and redirects only for `UNAUTHORIZED`, so a revoked session can leave protected content visible. This violates `docs/agents/data-access.md` (“authorization failures must clear or block protected content”) and `docs/agents/dashboard.md`’s authorization-failure boundary. Preserve the authentication category.

2. **Existing primitives are bypassed.** `apps/server/src/components/forms/catalog-create-form.tsx:90,127` and `catalog-source-form.tsx:111` introduce native select/checkbox controls despite existing Base UI `Select`/`Checkbox` primitives. `docs/agents/dashboard.md` requires shadcn/Base UI components and generated field/label/error primitives. Reuse the supported controls.

3. **Handled failures bypass `tryCatch`.** `packages/services/src/catalog-validation.ts:251,279` uses native catches for ordinary validation recovery without framework or cleanup requirements. `catalog.ts:143` and `apps/cli/tests/catalog.spec.ts:1407,1433,1475,1509` use `.catch` for handled failures. `docs/agents/data-access.md`’s Errors rule and `code-style.md` require the shared error-first convention.

4. **Awaited results lack named intermediates.** `apps/server/runtime/start.ts:298,314,322,352` nests awaited service results inside `c.json`; `packages/services/src/tool-preparation-worker.ts:239` immediately accesses an awaited import; `catalog.ts:578` embeds an awaited result in an object. These breach `docs/agents/code-style.md`: “Name awaited intermediate results before parsing, transforming, or returning them.”

5. **Contract subsets are copied.** `packages/services/src/catalog.ts:417–422` redeclares the four-field catalog selection; `apps/server/src/components/catalog/catalog-import.tsx:16` copies its editing payload subset. `docs/agents/data-access.md`’s Derived types rule requires schema/registry-derived types and `Pick`/`Omit`.

Two baseline judgment calls:

- **Possible Repeated Switches:** `catalog.ts:428–435` and `catalog-connection.ts:21–32` repeat the origin lookup cascade, including `origin === "local"` and `origin === "bundled"`. A shared candidate lookup would prevent divergence.
- **Possible Duplicated Code:** `apps/cli/tests/catalog.ts:102–115,148–161` repeats the signed-envelope builder: `formatVersion: 1`, `payload: payload.toString("base64url")`, signature mapping and encoding. Reuse one fixture signing helper.
