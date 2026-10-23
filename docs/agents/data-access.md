# Data access and contracts

## One contract and service boundary

Shared backend services own operation contracts and enforce validation and permissions. Start server functions, Hono routes, and MCP handlers adapt those same operations; they do not each implement business rules. See [architecture](architecture.md).

Browser code imports browser-safe schemas and types, never server implementations or secret configuration. Reuse schemas for early validation and forms while keeping authoritative parsing at the service boundary. Validate external/untrusted values before treating them as domain data.

## Registries

Organize dashboard data access into domain files with explicit `index.ts` registries:

- `queries/` exports `queryOptions`, `QueryInput`, and `QueryOutput`.
- `mutations/` exports `mutationOptions`, `MutationInput`, and `MutationOutput`.
- `server-fns/` exports `serverFns` and browser-safe `inputValidators`, using matching domain/operation names.

Server-function wrappers invoke services directly on the server. Their validators reuse the shared contracts; the registry does not become a second schema or permission implementation. Keep framework-specific request/response details in the wrapper.

Query factories own query keys and fetching functions. Mutation factories own shared mutation behavior. Reuse registered factories for hooks, route preloads, invalidation, refetching, and other cache access rather than reconstructing keys or fetch calls at each consumer. Check the installed TanStack APIs before implementing these factories.

## Derived types

Infer contracts at their definitions and derive types from the registries at consumers. For example, a list item's type comes from `QueryOutput['connections']['list'][number]` if the registered query returns an array. Use indexed access, `Pick`, and `Omit` for subsets rather than declaring another interface for the same payload.

Keep query/mutation input and output maps tied to their actual factories. Shared type helpers should serve a real repeated need, not create a speculative type framework. UI-only props may be independently defined when they describe UI state rather than duplicate a backend contract.

## Query ownership and cache behavior

Data consumers own their queries. Use suspense for required data with appropriate boundaries; use ordinary queries when local loading state, conditional execution, or placeholder behavior is intentional. A required preload failure must reach its error boundary. Suppress an optional preload failure only when the consumer handles that missing data explicitly.

Consumers may compose presentation options such as `enabled` and `select`. When selected data becomes a shared/exported contract, register a named selected factory and derive its output type. Keep the cached raw data shape consistent.

Invalidate and refresh through registered factories after successful writes. Preserve usable stale content for ordinary background refresh failures when appropriate; authorization failures must clear or block protected content. Do not silently convert failed queries into empty lists or success-shaped defaults.

## Mutation behavior

Keep mutation results named, such as `createConnectionMutation`, instead of destructuring away their ownership. Use `mutate` with lifecycle callbacks for event-driven submission; use `mutateAsync` when a surrounding workflow needs its promise.

Put closing, navigation, and form-reset behavior after confirmed success. Keep failed input available and surface errors through the owning form/page. Coordinate cache refresh in the mutation lifecycle and return its promise when the pending state should include that work. Use the callback-provided query client when supported by the installed API.

Avoid repeating the same error translation or user notification at every layer. Shared mutation behavior and per-operation UI handling must have clear ownership.

## Errors

Use plain `await` when a failure should propagate. Where code must recover, translate, or otherwise handle a failure, use the shared error-first `tryCatch` convention: `[error, data]`, checking the error rather than the truthiness of data. Successful results can be `null`, `false`, or `0`.

Keep the helper small and shared. It must capture synchronous invocation failures and promise rejections, preserve existing `Error` objects, and retain other thrown values as causes. Do not use it to swallow errors or wrap every call mechanically.

Framework redirects, not-found signals, and response control flow must retain their intended behavior. Use native `try`/`catch` or `try`/`finally` when framework semantics or cleanup require them; do not flatten those signals into ordinary service errors.

Services expose transport-neutral failures. Adapters map them to safe Start, HTTP, or MCP results. Do not rely on error subclass identity surviving serialization, and do not expose tokens, upstream response bodies, stack traces, or internal configuration in consumer-facing errors.
