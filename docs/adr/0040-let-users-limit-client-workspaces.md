# 0040: Let users limit Client workspaces

A User can set an allowed Workspace list for their own Client Authorization. The list limits new Connection Grants, discovery, and tool calls alongside the User’s current Workspace access and the Client’s tool grants. Shared Workspace Owners and Admins continue to manage their members’ grants for their Workspace.

Existing and newly authorized Clients without a saved limit retain their explicit grants and can be granted tools from any Workspace the User can access. Excluding a Workspace pauses the Client's saved Connection Grants there. Adding it back resumes saved selections within current Workspace membership, Member Connection Grants, and observed tool policy. Leaving a Shared Workspace still clears its Client grants under [ADR 0038](0038-give-each-client-authorization-its-own-connection-grants.md).
