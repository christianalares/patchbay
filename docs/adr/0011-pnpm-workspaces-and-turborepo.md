# Use pnpm workspaces and Turborepo

Keep the server application, CLI, shared backend services, and browser-safe contracts in a pnpm workspace, with Turborepo coordinating their build and verification tasks. This gives the product explicit dependency boundaries and shared code at the cost of workspace and build configuration, while the dashboard, management API, and MCP interface still run in one deployed server. Keep one domain glossary across the workspace and extract additional libraries only when concrete consumers justify them.
