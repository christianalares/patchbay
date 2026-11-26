import { shortcutBootstrapQuery } from "@patchbay/contracts";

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

## Use this shortcut

Read the local Patchbay shortcut manifest for configured endpoint contributions, or corroborate the installation and Access Group identities with a current catalog. Use the configured Patchbay MCP server for that endpoint. To verify a catalog, search for \`${shortcutBootstrapQuery}\`, describe \`skills.list\` and read through the final complete page using its current fingerprint.

When the user selects an Access Group, stay in that group. Ask which group they mean if the display label is ambiguous. Otherwise use a current contributing endpoint that permits the requested action. Show labels for orientation and route by the verified IDs.

Run \`patchbay.search\` with \`connectionId\` set to the Connection ID above and a query for the requested tool. Stay scoped to this UUID. Use \`patchbay.describe\` for the selected permitted tool, then \`patchbay.call\` with the described Connection ID, tool ID, current definition fingerprint and requested arguments. Current Access Group permissions govern every call.

On a confirmed permission or pre-dispatch failure, return to discovery for the same Connection and honor any explicit Access Group selection. Treat \`mayHaveExecuted: true\`, a lost response or unclear dispatch status as possible dispatch. Report the outcome or uncertainty and avoid automatic retries or rerouting. This shortcut leaves local files alone.
`;
}
