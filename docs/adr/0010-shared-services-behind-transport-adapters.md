# Share backend services behind Start, Hono, and MCP adapters

TanStack Start server functions call shared backend services directly in process, while Hono management endpoints and MCP handlers adapt those same services in the single deployable server. Validation and permission enforcement belong at the shared service boundary, with adapters responsible for verified request context and protocol-specific results. This avoids a required HTTP round trip from the server to itself while requiring deliberate separation between browser-safe contracts, server implementations, and transport code.
