export function renderConnectionShortcut(
  name: string,
  installationId: string,
  connectionId: string,
) {
  // Only the portable name and trusted routing identifiers enter the file.
  return `---
name: ${name}
description: Selects a specific Patchbay Connection. Use when the user requests this Connection.
---

# ${name}

Patchbay installation ID: \`${installationId}\`
Connection ID: \`${connectionId}\`

Use the Connection ID to scope discovery on the matching Patchbay installation.
Current Access Group permissions govern the tools available for this Connection.
`;
}
