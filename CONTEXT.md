# Patchbay

Patchbay brings tools from named Connections together for use by selected consumers.

## Language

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
A named source of tools in a Patchbay installation. An external Connection links to a service or MCP server and may select an account or resource scope. Several Connections can exist for the same service, such as Notion Private and Notion Work.
_Avoid_: Using the service name alone when a particular connection is intended.

**Built-in Patchbay Connection**:
The permanent Connection whose tools are provided by Patchbay itself.

**Client**:
One configured setup of an MCP app with its own **Client Authorization**.

**Client Authorization**:
A revocable permission for one **Client**, with its own **Connection Grants** and an optional **Workspace** limit.
_Avoid_: Client password, group key when referring to this permission.

**Workspace**:
The ownership boundary for **Connections**. A **Workspace** is either a **Personal Workspace** or a **Shared Workspace**.
_Avoid_: Organization in product language.

**Personal Workspace**:
A **Workspace** owned by one person. Its owner is its only human participant.

**Shared Workspace**:
A **Workspace** where people collaborate through membership and roles. Member invitations are available only in **Shared Workspaces**.

**Workspace Member**:
A person who belongs to a **Shared Workspace** and has a role there.

**Workspace Owner**:
A **Workspace Member** with authority to appoint admins and owners in that **Shared Workspace**.

**Workspace Admin**:
A **Workspace Member** who can manage a **Shared Workspace** and change its members' **Connection Grants**, including their own.

**App Owner**:
The User designated by the deployment to invite people to create a Patchbay account. An account invitation gives its recipient a **Personal Workspace**.

**Installation Operator**:
The authority responsible for self-hosted installation setup, backup, and recovery, independent of any **Workspace** membership or role. Hosted **Users** can join without an Installation Operator.

**Connection Grant**:
An assignment of selected tools from one **Connection** to a **Workspace Member** or **Client Authorization**.

**Account Invitation**:
A single-use link from the **App Owner** that lets a new **User** create a Patchbay account and Personal Workspace.

**Workspace Invitation**:
An invitation to join a **Shared Workspace**. The inviter assigns a role and initial **Connection Grants** that take effect when a new recipient signs up through the invitation or an existing User accepts.
