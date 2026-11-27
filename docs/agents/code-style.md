# Code style

## Readability

- Use braces for control-flow bodies, including single-statement branches.
- Separate logical steps with one blank line. For example, group setup declarations and give standalone guards, main work, and the final return or throw room to read. Keep connected `if`/`else if`/`else` branches together.
- Name awaited results before parsing, validating, or transforming them. Direct returns can forward a result. Preserve evaluation order, concurrency, and rejection handling when moving an `await`.
- Use explicit blocks and `return` statements for multiline arrow-function return expressions, including JSX and object literals. Concise single-line expressions may remain concise.
- Use stable kebab-case file/folder names, except for framework-required or generated names. Name components and functions for their role in Patchbay.
- Keep functions and modules focused. Extract repeated responsibilities when there is a concrete need; avoid catch-all utilities and speculative abstractions.

Use plain `await` for propagation and error-first `tryCatch` for failures that need handling, as described in [data access](data-access.md). Handle the error once at the layer that can make a meaningful decision.

## TypeScript

Use strict TypeScript. Infer types at definitions and derive contract types rather than copying payload shapes into interfaces. Use `unknown` at untrusted boundaries and validate before narrowing. Avoid `any`, non-null assertions, and broad casts used to hide a contract mismatch.

Keep browser-safe contracts separate from server-only modules. Types and schemas are shared deliberately; a convenient import must not pull database code or credentials into the browser.

## Enforcement

Biome formats JS and TS with two spaces, a 100-column target, single quotes and semicolons as needed. It enforces braced control flow and the [Lucide import boundary](dashboard.md#icons). Review spacing between logical steps, names for awaited results, and multiline arrow returns in context.

Keep the recommended rules and scope any exceptions to the affected rule and file. Generated route trees and Drizzle snapshot metadata have explicit exclusions. The root [TypeScript config](../../tsconfig.json) enables strict checking of optional properties, indexed access, unused locals and parameters, switch fallthrough, and side-effect imports.

Run `pnpm quality` for the same formatting, lint, import organization and type checks used on pull requests. Run `pnpm format` to write formatting, or use `pnpm format:check`, `pnpm lint`, and `pnpm typecheck` to check each concern individually. Package-level checks remain available for scoped work. Use content and link checks for documentation edits.
