# Patchbay

Patchbay brings named external-service connections together for use by selected consumers.

## Language

**Owner**:
The installation's single administrative identity, separate from consumers and Access Groups.
_Avoid_: Consumer account, group administrator.

**Management Credential**:
A separately revocable credential authorizing a CLI or API caller to administer an installation on behalf of its Owner. It does not represent a consumer Client Authorization or local recovery authority.
_Avoid_: Client Authorization, Enrollment Password when referring to administrative access.

**Consumer**:
A person, bot, or other automated system using Patchbay's tools through an MCP client. A consumer does not imply a human user account.
_Avoid_: User when referring to people and automated systems together.

**Provider**:
A service type available to connect to in Patchbay, such as Notion, GitHub, or a custom MCP service. Several connections can use the same provider.
_Avoid_: Connection when referring to the reusable service type.

**Provider Definition**:
A reusable description of a provider's connection and authentication requirements and how its tools are exposed. It does not contain saved account credentials.

**Provider Catalog**:
The collection of provider definitions available when creating connections. It is distinct from the installation's configured connections.

**OAuth App Registration**:
An installation's saved registration of an app at an external provider, reusable by several Connections. It identifies the client requesting access; each Connection has its own authorized account grant.

**Connection**:
A named, configured link to an external service or MCP server, including any account or resource scope selected for that link. Several connections can exist for the same service, such as Notion Private and Notion Work.
_Avoid_: Using the service name alone when a particular connection is intended.

**Credential Scope**:
A named credential within one Connection, authorizing a particular set of tools for the same declared source account or resource.
_Avoid_: Access Group, consumer authority.

**Access Group**:
A named access policy selecting connections and tools from the installation's shared catalog. Several client authorizations can use the same Access Group, and a connection can be available to several groups.
_Avoid_: Tenant, workspace, organization when referring to this access boundary.

**Client Authorization**:
An authorization allowing an MCP client to use one Access Group. An Access Group can have several client authorizations.
_Avoid_: Client password, group key when referring to this permission.

**Enrollment Password**:
A reusable secret that lets its holder authorize additional MCP clients for one Access Group. It represents enrollment authority rather than a particular person or client.
_Avoid_: User password, client password.
