# 0038: Give each Client Authorization its own Connection Grants

In the collaborative model, each **Client Authorization**, shown as a **Client** in the dashboard, has its own **Connection Grants** so a person can scope and revoke each client independently. Members can authorize their own Clients, whose Shared Workspace discovery and tool calls require both the Client's grant and the owner's current Member Connection Grant, so a reduction in the member's access applies immediately across their Clients.

A new authorization starts with zero tool access, and the person authorizing the Client chooses its initial grants during OAuth consent. **Select all current tools** fills the selection with the tools the person can currently use across their Workspaces. Newly available Connections and tools need an explicit Client grant.

When a member leaves a Shared Workspace, remove that Workspace's grants from all of their Clients. Their Personal Workspace and other Shared Workspace grants stay in place. If they rejoin, they grant their Clients access to that Workspace again explicitly.

Use OAuth for Clients, including unattended automations that run after browser approval. At cutover, convert each existing Client Authorization's effective Connection and tool access into explicit grants so that existing authorizations can continue without another OAuth approval. Remove Bot identities, grants, and tokens at cutover.

The [client grant cutover contract](../design/client-grants-cutover-contract.md) specifies how upgrade and restore handle unavailable tools, large Client grants, and retired Bot listener settings.

People can edit grants for their own Clients from the **Clients** page by choosing what a Client can access, or from a Connection's **Access** page by choosing which of their Clients can access it. Both views edit the same grants. Shared Workspace Owners and Admins manage member grants for their Workspace.

[ADR 0040](0040-let-users-limit-client-workspaces.md) adds an optional Workspace limit to these grants.

Clearing all tool selections keeps the Connection Grant available to edit in the dashboard and withdraws it from Client discovery. The confirmed **Remove grant** action deletes the saved grant.
