# Code style

## Readability

- Use braces for control-flow bodies, including single-statement branches.
- Separate logical steps with blank lines. Keep related statements together rather than spacing every line mechanically.
- Name awaited intermediate results before parsing, transforming, or returning them. Avoid nesting operations such as `parse(await fetchValue())`.
- Use explicit blocks and `return` statements for multiline arrow-function return expressions, including JSX and object literals. Concise single-line expressions may remain concise.
- Use stable kebab-case file/folder names, except for framework-required or generated names. Name components and functions for their role in Patchbay rather than their source reference project.
- Keep functions and modules focused. Extract repeated responsibilities when there is a concrete need; avoid catch-all utilities and speculative abstractions.

Use plain `await` for propagation and error-first `tryCatch` for failures that need handling, as described in [data access](data-access.md). Handle the error once at the layer that can make a meaningful decision.

## TypeScript

Use strict TypeScript. Infer types at definitions and derive contract types rather than copying payload shapes into interfaces. Use `unknown` at untrusted boundaries and validate before narrowing. Avoid `any`, non-null assertions, and broad casts used to hide a contract mismatch.

Keep browser-safe contracts separate from server-only modules. Types and schemas are shared deliberately; a convenient import must not pull database code or credentials into the browser.

## Enforcement

Use Biome for formatting and linting, alongside strict TypeScript checks. Encode mechanically checkable rules, including braced bodies and restricted application icon imports, when configuring the toolchain. Document the remaining readability rules for review.

Use the selected Biome version's supported configuration. Do not copy another project's blanket rule disables or invent a lint rule that the installed tool cannot enforce. Scope generated-file exclusions narrowly.

The workspace provides `pnpm typecheck`, `pnpm lint`, and `pnpm format`; Turborepo runs package checks and Biome checks code/configuration. Generated route trees and Drizzle snapshot metadata have narrowly scoped exclusions. Documentation changes require content/link checks rather than code formatting.
