# 0030: Manage live MCP client access across Workspaces

In the original collaborative model, a person's **Client Authorization** starts with their Personal Workspace and every Shared Workspace they can access. Each client automatically includes Shared Workspaces the person joins later by default, and the person can turn off this behavior or exclude individual Workspaces for that client in the dashboard. Consent explains this continuing delegation, and discovery and invocation use current membership and Connection Grants so policy changes apply at the existing MCP URL without repeating consent.

[ADR 0014](0014-group-bound-consumer-oauth.md) describes the existing installation-level enrollment model.

[ADR 0038](0038-give-each-client-authorization-its-own-connection-grants.md) replaces automatic Workspace access with explicit grants chosen during consent for new Client Authorizations and carried over from current access for existing ones.
