# 0027: Discover first-party tools through the Patchbay Connection

Each installation provides a permanent, non-removable `Patchbay` Connection in the dashboard’s installed Connections and serves its operations in process. Agents discover and invoke skill sync through the existing `patchbay.search`, `patchbay.describe`, and `patchbay.call` tools, so an existing client can discover permitted additions on its next search without refreshing its top-level MCP tool list.

Skill sync uses the calling Client Authorization’s Access Group to determine which external Connections contribute shortcuts. Owner management continues to require separate authority.

The [server contract](../design/connection-shortcut-server-contract.md) defines storage, discovery and the operation schemas. The [client contract](../design/connection-shortcut-client-contract.md) defines endpoint inventory evidence and local reconciliation.
