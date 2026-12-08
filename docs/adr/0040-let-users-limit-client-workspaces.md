# 0040: Let users limit Client workspaces

A User can set an allowed Workspace list for their own Client Authorization. The list limits new Connection Grants, discovery, and tool calls alongside the User’s current Workspace access and the Client’s tool grants. Shared Workspace Owners and Admins continue to manage their members’ grants for their Workspace.

Existing and newly authorized Clients without a saved limit retain their explicit grants and can be granted tools from any Workspace the User can access. Saving a limit removes Connection Grants outside the selected Workspaces in the same transaction. Adding a Workspace to the list makes its Connections eligible for new grants.
