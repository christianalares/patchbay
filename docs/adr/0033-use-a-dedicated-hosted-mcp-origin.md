# 0033: Use a dedicated hosted MCP origin

For hosted Patchbay, serve the marketing site at `https://patchbay.dev`, the dashboard and OAuth authorization server at `https://app.patchbay.dev`, and the canonical human MCP resource at `https://mcp.patchbay.dev/mcp`. The MCP hostname serves protected resource metadata that identifies the dashboard authorization server, which issues tokens for the exact MCP resource URL. Routing by hostname lets the marketing site move independently of MCP while the dashboard and MCP share the same Patchbay runtime and authorization state.
