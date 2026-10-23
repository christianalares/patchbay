# OAuth for MCP consumers

MCP consumers authorize through OAuth rather than copying static Patchbay API keys into client configuration. Upstream connections may still use OAuth, API keys, or other authentication required by their providers, with those credentials held by the Patchbay server. This separates the client configuration experience from provider capabilities and keeps support for custom MCP servers that do not offer OAuth.

Management access uses a separate owner login created during setup, with recovery through the server's local CLI. Access Group Enrollment Passwords do not grant administration access; human consumer accounts remain deferred.

The user accepted these boundaries on 2026-10-23. OAuth still uses client-managed credentials internally; exact administrative session and recovery mechanisms need implementation design.
