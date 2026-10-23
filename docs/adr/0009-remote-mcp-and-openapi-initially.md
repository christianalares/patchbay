# Support remote MCP and OpenAPI in the first version

The first version supports remote HTTP MCP servers and tools derived from OpenAPI descriptions, covering both existing MCP services and ordinary APIs described as data. Local stdio MCP process management and generic GraphQL import are deferred unless a required launch integration establishes a need. This keeps the initial adapter scope bounded while preserving a provider catalog that can grow independently of software releases.

The user accepted this scope on 2026-10-23. Actual provider coverage, API-description compatibility, upstream OAuth behavior, and client interoperability require end-to-end verification.
