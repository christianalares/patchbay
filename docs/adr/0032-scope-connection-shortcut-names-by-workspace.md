# 0032: Scope Connection Shortcut names by Workspace

In the collaborative model, prepend each generated Connection Shortcut with a Workspace's Shortcut Prefix, fixed to `personal` for Personal Workspaces. Suggest a prefix when creating a Shared Workspace, let its Owners and Admins edit the saved prefix, and retain it when the Workspace display name changes. Validate the complete generated name on changes and reject collisions with an error showing the conflicting slug so the user can choose another name or prefix.

The installation and Connection IDs remain the shortcut's identity. Changing a prefix changes the generated names, and the next successful skill sync reconciles the renames.

[ADR 0028](0028-unique-connection-shortcut-names.md) describes the existing installation-level naming rule. The [client sync contract](../design/connection-shortcut-client-contract.md#apply-catalog-and-filesystem-changes) describes how sync handles renamed skills and preserves local edits.
