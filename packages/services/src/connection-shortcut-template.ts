import { shortcutBootstrapQuery } from "@patchbay/contracts";

export function renderConnectionShortcut(
  name: string,
  installationId: string,
  connectionId: string,
  humanClient = false,
) {
  const selection = humanClient
    ? "Check current contributing endpoints for a permitted tool. Show labels for orientation and route by the verified IDs."
    : "When the user selects an Access Group, resolve the selection to its verified group ID and stay in that group, including during fallback. Account for verified retained group identities when a configured endpoint is unavailable. Ask for the group UUID if several groups share the requested label or if available configuration and group evidence cannot establish its uniqueness. With no group selected, check current contributing endpoints for a permitted tool. Show labels for orientation and route by the verified IDs.";
  const permission = humanClient
    ? "Current Client Authorization Workspace access and Connection Grants govern every call."
    : "Current Access Group permissions govern every call.";
  const fallback = humanClient
    ? "On a confirmed permission or pre-dispatch failure, return to discovery for the same Connection."
    : "On a confirmed permission or pre-dispatch failure, return to discovery for the same Connection and honor any explicit Access Group selection.";
  // Only the portable name and trusted routing identifiers enter the file.
  return `---
name: ${name}
description: Selects a specific Patchbay Connection. Use when the user requests this Connection.
---

# ${name}

Patchbay installation ID: \`${installationId}\`
Connection ID: \`${connectionId}\`

## Use this shortcut

Find configured endpoints contributing this installation ID and Connection ID. Read their identities from the local Patchbay shortcut manifest or corroborate them with current catalogs. To verify a catalog on an endpoint, search for \`${shortcutBootstrapQuery}\`, describe \`skills.list\` and read through the final complete page using its current fingerprint. If an alias cannot provide a complete valid catalog, try the other configured aliases of the same resource URL before selecting an endpoint for invocation.

${selection}

Run \`patchbay.search\` with \`connectionId\` set to the Connection ID above and a query for the requested tool. Stay scoped to this UUID. Use \`patchbay.describe\` for the selected permitted tool, then \`patchbay.call\` with the described Connection ID, tool ID, current definition fingerprint and requested arguments. ${permission}

${fallback} Treat \`mayHaveExecuted: true\`, a lost response or unclear dispatch status as possible dispatch. Report the outcome or uncertainty and avoid automatic retries or rerouting. This shortcut leaves local files alone.
`;
}
