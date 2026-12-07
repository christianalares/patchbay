import { randomUUID } from 'node:crypto'
import {
  activityClientMetadataSchema,
  builtInPatchbayConnection,
  toolCallSchema as callSchema,
  connectionInventoryInputSchema,
  connectionSettingsSchema,
  personalWorkspaceName,
  toolSearchSchema as searchSchema,
  shortcutBootstrapQuery,
  toolTargetSchema as targetSchema,
} from '@patchbay/contracts'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { and, eq } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { z } from 'zod'
import { pruneActivity } from './activity.js'
import type { BackupFence } from './backup-fence.js'
import { botGrantedConnections, currentBotConnectionGrant } from './bot-connection-grants.js'
import { searchBuiltInConnectionTools } from './built-in-connection-tools.js'
import { collaborativeOrganization, workspace } from './collaborative-schema.js'
import { connectionWorkspaceFilter } from './connection-authority.js'
import { discoverConnectionTools } from './connection-discovery.js'
import {
  type ConnectionInventoryInput,
  connectionInventoryPage,
  connectionInventorySearchItem,
  connectionInventoryTool,
  type InventoryConnection,
  isConnectionInventoryBootstrap,
} from './connection-inventory.js'
import { connectionSecretStore } from './connection-secret.js'
import {
  humanShortcutTools,
  shortcutGetInput,
  shortcutListInput,
  shortcutTools,
} from './connection-shortcut-tools.js'
import { createConnectionShortcuts } from './connection-shortcuts.js'
import type { createConsumerService } from './consumer.js'
import {
  credentialRoute,
  discoverCredentialScopes,
  rejectCredentialScope,
  scopedSettings,
} from './credential-scopes.js'
import {
  currentMemberConnectionGrant,
  memberGrantedConnections,
} from './member-connection-grants.js'
import { invokeOpenapiTool } from './openapi-invocation.js'
import {
  restoreConnectionGate,
  restoreConnectionReady,
  restrictedRestoredWorkspaces,
} from './restore-repairs.js'
import {
  accessGroupGrant,
  collaborativeUser,
  connection,
  connectionTool,
  toolCallOutcome,
} from './schema.js'
import { workspaceConnectionIsPaused } from './shared-connection-credentials.js'
import { invokeSlackTool } from './slack-session.js'
import { createToolExecution, sqliteToolAttempts } from './tool-execution.js'
import { invokeRemoteTool } from './tool-invocation.js'
import { installToolObservation } from './tool-observations.js'
import { effectiveClassification, effectiveToolPolicy, savedToolPolicy } from './tool-policy.js'
import { prepareOpenapi, validateToolValue } from './tool-preparation.js'
import { toolSearchPage } from './tool-search-page.js'
import {
  type createUserClientAuthorizations,
  userClientSelectsWorkspace,
} from './user-client-authorizations.js'
import { createWorkspaceActivity, type WorkspaceCall } from './workspace-activity.js'
import type { createWorkspaceBots } from './workspace-bots.js'
import { assertWorkspaceConnectionNetwork } from './workspace-connection-network.js'

export type ConsumerToolAuthority =
  | {
      kind: 'bot'
      authorizationId: string
      resource: string
    }
  | {
      kind?: never
      authorizationId: string
      clientId: string
      resource: string
      expiresAt: number
    }
export const openapiResponsesSchema = z.object({
  responses: z.array(z.object({ status: z.string(), media: z.string(), schema: z.json() })),
})
export const definitionSchema = z.looseObject({
  name: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  inputSchema: z.object({ type: z.literal('object') }).catchall(z.json()),
  outputSchema: z.record(z.string(), z.json()).optional(),
})
export function toolUnavailable() {
  return new OperationError(
    'TOOL_UNAVAILABLE',
    'This tool is unavailable under current access. Search the permitted tools again.',
  )
}
export function invalidToolInput() {
  return new OperationError(
    'INPUT_INVALID',
    'Supply only the documented tool arguments with valid identifiers and JSON values.',
  )
}
export function createConsumerToolService(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  consumer: ReturnType<typeof createConsumerService>,
  userClients: ReturnType<typeof createUserClientAuthorizations> | null,
  bots: ReturnType<typeof createWorkspaceBots> | null,
  upstreamOAuth: ReturnType<typeof import('./upstream-oauth.js').createUpstreamOAuthService>,
  work: BackupFence,
  slackDevelopment = false,
) {
  const recentActivity = createWorkspaceActivity((id) => userClients?.records.get('Client', id))
  const execution = createToolExecution(sqliteToolAttempts(db), consumer.coordinator, work)
  const secrets = connectionSecretStore(key, installationId)
  const shortcuts = createConnectionShortcuts(db, key, installationId)
  function authority(context: ConsumerToolAuthority) {
    if (context.kind === 'bot') {
      const saved = bots?.binding(context.authorizationId)

      if (!saved) {
        throw toolUnavailable()
      }

      return saved
    }

    const saved = userClients
      ? userClients.binding(context.authorizationId)
      : consumer.binding(context.authorizationId)

    if (
      !saved ||
      saved.clientId !== context.clientId ||
      saved.resource !== context.resource ||
      !Number.isFinite(context.expiresAt) ||
      context.expiresAt * 1000 <= Date.now()
    ) {
      throw toolUnavailable()
    }

    return saved
  }
  function groupAuthority(context: ConsumerToolAuthority) {
    const saved = authority(context)

    if (!('groupId' in saved)) {
      throw toolUnavailable()
    }

    return saved
  }

  function shortcutAuthority(context: ConsumerToolAuthority) {
    const saved = authority(context)

    if ('botId' in saved) {
      throw toolUnavailable()
    }

    return saved
  }

  function eligibleConnection(authorization: ReturnType<typeof authority>, connectionId: string) {
    const isBot = 'botId' in authorization
    const userAuthorization = !isBot && 'workspaceId' in authorization ? authorization : undefined
    const clientGrants = userAuthorization?.connectionGrants
    const clientSelections = clientGrants?.[connectionId]

    if (clientGrants && !clientSelections) {
      return undefined
    }

    const groupId = 'groupId' in authorization ? authorization.groupId : null
    const workspaceId = 'workspaceId' in authorization ? authorization.workspaceId : null
    const grant = groupId
      ? db
          .select()
          .from(accessGroupGrant)
          .where(
            and(
              eq(accessGroupGrant.groupId, groupId),
              eq(accessGroupGrant.connectionId, connectionId),
            ),
          )
          .get()
      : undefined

    if (groupId && !grant) {
      return undefined
    }

    const directGrant = isBot
      ? currentBotConnectionGrant(db, authorization, connectionId)
      : userAuthorization && !clientGrants
        ? currentMemberConnectionGrant(db, userAuthorization.userId, connectionId)
        : undefined

    if (isBot && !directGrant) {
      return undefined
    }

    const saved = db
      .select()
      .from(connection)
      .where(
        and(
          eq(connection.id, connectionId),
          isBot || !directGrant ? connectionWorkspaceFilter(workspaceId) : undefined,
        ),
      )
      .get()
    // The selection can only narrow current Personal ownership or a Shared grant.
    if (
      !saved ||
      (saved.workspaceId &&
        (restrictedRestoredWorkspaces(db).has(saved.workspaceId) ||
          !restoreConnectionReady(db, saved.id))) ||
      workspaceConnectionIsPaused(db, saved) ||
      (userAuthorization && !userClientSelectsWorkspace(db, userAuthorization, saved.workspaceId))
    ) {
      return undefined
    }

    return { saved, groupId, grant, directGrant, clientSelections }
  }

  function connectionAccess(
    context: ConsumerToolAuthority,
    connectionId: string,
    toolId?: string,
    requireDefinition = true,
  ) {
    const eligible = eligibleConnection(authority(context), connectionId)

    if (!eligible) {
      throw toolUnavailable()
    }

    const { saved, groupId, grant, directGrant, clientSelections } = eligible
    const tool = toolId
      ? db
          .select()
          .from(connectionTool)
          .where(and(eq(connectionTool.id, toolId), eq(connectionTool.connectionId, connectionId)))
          .get()
      : undefined
    const mode = clientSelections ? 'selected' : (grant?.mode ?? directGrant?.mode ?? 'all')
    const policyFor = (id: string): Parameters<typeof effectiveToolPolicy>[2] => {
      return groupId
        ? savedToolPolicy(db, groupId, id)
        : (clientSelections ?? directGrant?.selections)?.[id]
    }
    const policy = tool ? policyFor(tool.id) : undefined

    if (
      toolId &&
      (!tool ||
        policy?.blocked ||
        ((requireDefinition || directGrant || mode !== 'all') &&
          !effectiveToolPolicy(mode, tool, policy).allowed))
    ) {
      throw toolUnavailable()
    }

    return {
      saved,
      tool,
      mode,
      policyFor,
      hasDirectGrant: !!(clientSelections ?? directGrant),
      policyRevision: groupId ? consumer.currentGroup(groupId)?.revision : directGrant?.revision,
    }
  }

  function shortcutCatalogScope(
    context: ConsumerToolAuthority,
    authorization: ReturnType<typeof shortcutAuthority>,
  ) {
    if ('groupId' in authorization) {
      const group = consumer.currentGroup(authorization.groupId)

      if (!group) {
        throw toolUnavailable()
      }

      return { groupId: group.id, groupName: group.name }
    }

    function get(id: string) {
      // Authorization failure aborts the snapshot. Connection exclusion
      // omits only this entry, including when grants change between requests.
      const eligible = eligibleConnection(shortcutAuthority(context), id)

      if (!eligible) {
        return undefined
      }

      const { saved, clientSelections } = eligible
      if (clientSelections && !hasCurrentClientGrant(saved.id, clientSelections)) {
        return undefined
      }

      return {
        connectionId: saved.id,
        connectionName: saved.name,
        name: saved.shortcutName,
      }
    }

    return {
      scope: 'human-client' as const,
      list() {
        return grantedConnections(authorization).flatMap(({ id }) => {
          const entry = get(id)

          return entry ? [entry] : []
        })
      },
      get,
    }
  }

  function assertConnectionReady(saved: typeof connection.$inferSelect) {
    restoreConnectionGate(db, saved.id)
    assertWorkspaceConnectionNetwork(saved.workspaceId, saved)

    if (saved.credentialStatus !== 'ready') {
      throw new OperationError(
        'CONNECTION_REAUTH_REQUIRED',
        "Replace this Connection's rejected credential before trying again.",
      )
    }
  }

  function permitted(
    context: ConsumerToolAuthority,
    connectionId: string,
    toolId?: string,
    requireDefinition = true,
  ) {
    const access = connectionAccess(context, connectionId, toolId, requireDefinition)
    assertConnectionReady(access.saved)

    return access
  }

  function observedTools(connectionId: string) {
    return db
      .select()
      .from(connectionTool)
      .where(eq(connectionTool.connectionId, connectionId))
      .all()
  }

  function hasCurrentClientGrant(
    connectionId: string,
    selections: NonNullable<ReturnType<typeof eligibleConnection>>['clientSelections'],
  ) {
    return observedTools(connectionId).some((tool) => {
      return effectiveToolPolicy('selected', tool, selections?.[tool.id]).allowed
    })
  }

  function searchAccess(context: ConsumerToolAuthority, connectionId: string) {
    const access = connectionAccess(context, connectionId)
    const { saved, hasDirectGrant, mode, policyFor } = access
    // A restricted grant can discover only from an existing valid approval.
    if (
      hasDirectGrant &&
      mode !== 'all' &&
      !observedTools(saved.id).some((tool) => {
        return effectiveToolPolicy(mode, tool, policyFor(tool.id)).allowed
      })
    ) {
      return null
    }

    return access
  }

  async function persistCredentialRejection(
    error: Error,
    saved: Pick<
      typeof connection.$inferSelect,
      'id' | 'credentialGeneration' | 'credentialRevision'
    >,
    fullSaved?: typeof connection.$inferSelect,
    credentialId?: string | null,
  ) {
    if (!isOperationError(error) || error.code !== 'CONNECTION_REAUTH_REQUIRED') {
      return
    }

    await work.beforeCredentialCompletion()
    await consumer.coordinator.run(() => {
      if (fullSaved && credentialId) {
        rejectCredentialScope(db, fullSaved, credentialId)

        return
      }

      db.update(connection)
        .set({ credentialStatus: 'reauth-required' })
        .where(
          and(
            eq(connection.id, saved.id),
            eq(connection.credentialGeneration, saved.credentialGeneration),
            eq(connection.credentialRevision, saved.credentialRevision),
          ),
        )
        .run()
    })
  }
  async function refresh(
    context: ConsumerToolAuthority,
    id: string,
    signal: AbortSignal,
    toolId?: string,
  ) {
    // Keep targeted preparation bound to the requested tool as policy changes.
    const check = () => {
      const access = toolId
        ? connectionAccess(context, id, userClients ? toolId : undefined, false)
        : searchAccess(context, id)

      if (!access) {
        throw toolUnavailable()
      }

      assertConnectionReady(access.saved)

      return access
    }
    let { saved } = check()
    const oauthSnapshot =
      saved.credentialType === 'oauth'
        ? await upstreamOAuth.acquire(saved, signal, () => {
            check()
          })
        : null
    saved = oauthSnapshot?.saved ?? saved
    const settings = connectionSettingsSchema.parse({
      adapter: saved.adapter,
      securityScheme: saved.securityScheme,
      securitySelections: saved.securitySelections,
      name: saved.name,
      providerName: saved.providerName,
      endpoint: saved.endpoint,
      network: saved.network,
      allowPlaintextCredentials: saved.allowPlaintextCredentials,
      protocolVersion: saved.protocolVersion,
      credential: {
        type: saved.credentialType,
        ...(saved.headerName ? { headerName: saved.headerName } : {}),
      },
    })
    const secret = oauthSnapshot
      ? oauthSnapshot.secret
      : saved.encryptedCredential
        ? await secrets.decrypt(saved, saved.encryptedCredential)
        : null
    const discoverySignal = AbortSignal.any([signal, AbortSignal.timeout(10_000)])
    const assertCurrent = () => {
      const current = check().saved

      if (
        current.revision !== saved.revision ||
        current.targetRevision !== saved.targetRevision ||
        current.credentialGeneration !== saved.credentialGeneration ||
        current.credentialRevision !== saved.credentialRevision ||
        current.oauthRefreshPending ||
        (saved.adapter === 'openapi' && current.revision !== saved.revision)
      ) {
        throw toolDefinitionChanged()
      }

      discoverySignal.throwIfAborted()
    }
    const [error, tools] = await tryCatch(() => {
      if (saved.adapter === 'openapi') {
        return prepareOpenapi(
          saved.openapiDocument ?? '',
          settings,
          saved.targetRevision,
          discoverySignal,
          saved.credentialType === 'oauth' ? upstreamOAuth.profile(saved) : undefined,
        )
      }

      if (saved.credentialScopes.length > 0) {
        return discoverCredentialScopes(saved, secrets, discoverySignal, assertCurrent)
      }

      return discoverConnectionTools(
        settings,
        secret,
        saved.targetRevision,
        discoverySignal,
        assertCurrent,
        slackDevelopment,
      )
    })

    if (error) {
      const scopeId =
        'credentialId' in error && typeof error.credentialId === 'string'
          ? error.credentialId
          : null
      await persistCredentialRejection(error, saved, saved, scopeId)

      throw error
    }

    await consumer.coordinator.run(() => {
      assertCurrent()
      installToolObservation(db, id, tools)
    })

    return { saved, settings, secret }
  }

  function grantedConnections(auth: ReturnType<typeof authority>) {
    if ('botId' in auth) {
      return botGrantedConnections(db, auth)
    }

    if ('workspaceId' in auth) {
      if (auth.connectionGrants) {
        return Object.keys(auth.connectionGrants).map((id) => ({ id }))
      }

      return [
        ...db
          .select({ id: connection.id })
          .from(connection)
          .where(eq(connection.workspaceId, auth.workspaceId))
          .all(),
        ...memberGrantedConnections(db, auth.userId),
      ]
    }

    return db
      .select({ id: accessGroupGrant.connectionId })
      .from(accessGroupGrant)
      .where(eq(accessGroupGrant.groupId, auth.groupId))
      .all()
  }

  function connectionWorkspaceLabel(workspaceId: string | null) {
    if (workspaceId === null) {
      return {}
    }

    const scope = db
      .select({
        personalOwnerId: workspace.personalOwnerId,
        sharedName: collaborativeOrganization.name,
      })
      .from(workspace)
      .leftJoin(
        collaborativeOrganization,
        eq(workspace.organizationId, collaborativeOrganization.id),
      )
      .where(eq(workspace.id, workspaceId))
      .get()
    const workspaceName = scope?.personalOwnerId ? personalWorkspaceName : scope?.sharedName

    return workspaceName ? { workspaceName } : {}
  }

  function listConnections(context: ConsumerToolAuthority, args: ConnectionInventoryInput) {
    const auth = authority(context)
    const connections: InventoryConnection[] = []

    for (const { id } of grantedConnections(auth)) {
      const eligible = eligibleConnection(auth, id)
      if (
        eligible &&
        (!eligible.clientSelections || hasCurrentClientGrant(id, eligible.clientSelections))
      ) {
        const { saved } = eligible
        connections.push({
          connectionId: id,
          connectionName: saved.name,
          providerName: saved.providerName,
          ...connectionWorkspaceLabel(saved.workspaceId),
        })
      }
    }

    const page = connectionInventoryPage(connections, args, context, key, installationId)
    authority(context)

    return page
  }

  const operations = {
    recentActivity,
    assertAuthority: authority,
    async search(context: ConsumerToolAuthority, input: unknown, signal: AbortSignal) {
      const parsed = searchSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidToolInput()
      }

      const args = parsed.data
      if (args.kind === 'connections') {
        return consumer.coordinator.run(() => {
          signal.throwIfAborted()

          return listConnections(context, args)
        })
      }

      if (args.kind === 'built-in-tools') {
        return consumer.coordinator.run(() => {
          signal.throwIfAborted()
          const auth = authority(context)
          const profile = 'botId' in auth ? 'bot' : 'groupId' in auth ? 'owner' : 'workspace'

          return searchBuiltInConnectionTools(profile, args, context, key, installationId)
        })
      }

      const auth = authority(context)
      const groupId = 'groupId' in auth ? auth.groupId : null
      const supportsShortcuts = !('botId' in auth)
      const maySkipUnavailable = (error: unknown) => {
        return (
          !args.connectionId &&
          !!userClients &&
          isOperationError(error) &&
          error.code === 'TOOL_UNAVAILABLE'
        )
      }
      const bootstrap =
        supportsShortcuts &&
        !args.connectionId &&
        args.query?.trim().toLowerCase() === shortcutBootstrapQuery.toLowerCase()
      const inventoryBootstrap = isConnectionInventoryBootstrap(args)
      const scopedToPatchbay = args.connectionId === builtInPatchbayConnection.id
      const builtInOnly = bootstrap || inventoryBootstrap || scopedToPatchbay
      const connections = builtInOnly ? [] : grantedConnections(auth)

      if (
        !builtInOnly &&
        args.connectionId &&
        !connections.some(({ id }) => id === args.connectionId)
      ) {
        throw toolUnavailable()
      }

      const discoveredIds: string[] = []
      const rejectedCredentials = new Map<string, Error>()
      for (const { id } of connections) {
        if (args.connectionId && args.connectionId !== id) {
          continue
        }

        const [error, refreshed] = await tryCatch(async () => {
          if (userClients && !searchAccess(context, id)) {
            return false
          }

          await refresh(context, id, signal)

          return true
        })

        if (error) {
          if (maySkipUnavailable(error)) {
            continue
          }

          if (
            args.connectionId ||
            !isOperationError(error) ||
            error.code !== 'CONNECTION_REAUTH_REQUIRED'
          ) {
            throw error
          }

          rejectedCredentials.set(id, error)
          continue
        }

        if (refreshed) {
          discoveredIds.push(id)
        }
      }
      // Discovery can await multiple upstreams. Recheck and project the final
      // search page in one synchronous turn so policy commits cannot interleave.
      authority(context)
      function liveSearchAccess(id: string) {
        try {
          return searchAccess(context, id)
        } catch (error) {
          if (maySkipUnavailable(error)) {
            return null
          }

          throw error
        }
      }
      const builtInItems =
        !supportsShortcuts ||
        inventoryBootstrap ||
        (!builtInOnly && (!groupId || args.connectionId))
          ? []
          : (groupId ? shortcutTools : humanShortcutTools).map(
              ({
                inputSchema: _input,
                outputSchema: _output,
                description: _description,
                summary,
                ...item
              }) => {
                return {
                  ...item,
                  title: undefined,
                  description: summary.slice(0, 300),
                  searchText: summary,
                }
              },
            )
      const inventoryItems =
        inventoryBootstrap || scopedToPatchbay
          ? [
              {
                ...connectionInventorySearchItem,
                title: undefined,
                searchText: connectionInventorySearchItem.description,
              },
            ]
          : []
      const discovered = []
      for (const id of discoveredIds) {
        const scope = liveSearchAccess(id)
        if (scope) {
          assertConnectionReady(scope.saved)
          discovered.push(scope)
        }
      }
      if (discovered.length === 0) {
        for (const [id, error] of rejectedCredentials) {
          if (!userClients || liveSearchAccess(id)) {
            throw error
          }
        }
      }
      const externalItems = discovered.flatMap(({ saved, mode, policyFor }) => {
        const workspaceLabel = connectionWorkspaceLabel(saved.workspaceId)

        return observedTools(saved.id)
          .filter((tool) => {
            return effectiveToolPolicy(mode, tool, policyFor(tool.id)).allowed
          })
          .map((tool) => {
            const definition = definitionSchema.parse(JSON.parse(tool.definition ?? 'null'))

            return {
              connectionId: saved.id,
              connectionName: saved.name,
              ...workspaceLabel,
              providerName: saved.providerName,
              toolId: tool.id,
              toolName: tool.name,
              description: (definition.description ?? '').slice(0, 300),
              searchText: definition.description ?? '',
              definitionFingerprint: tool.fingerprint,
              title: definition.title,
            }
          })
      })
      const items = [...builtInItems, ...inventoryItems, ...externalItems]
        .filter((item) => {
          return (
            bootstrap ||
            inventoryBootstrap ||
            [
              item.connectionName,
              item.providerName,
              item.toolName,
              item.title ?? '',
              item.searchText,
            ].some((text) => {
              return text.toLowerCase().includes((args.query ?? '').toLowerCase())
            })
          )
        })
        .map(({ searchText: _searchText, title: _title, ...item }) => item)
        .sort((a, b) => {
          return a.connectionId.localeCompare(b.connectionId) || a.toolId.localeCompare(b.toolId)
        })
      const group = groupId ? consumer.currentGroup(groupId) : undefined
      const binding = JSON.stringify([
        context.authorizationId,
        context.resource,
        group?.revision,
        args.query ?? '',
        args.connectionId ?? null,
        args.limit,
        discovered.map(({ saved, policyRevision }) => {
          return [
            saved.id,
            saved.revision,
            db
              .select({
                id: connectionTool.id,
                revision: connectionTool.observationRevision,
                classificationRevision: connectionTool.classificationRevision,
                available: connectionTool.available,
              })
              .from(connectionTool)
              .where(eq(connectionTool.connectionId, saved.id))
              .orderBy(connectionTool.id)
              .all(),
            ...(typeof policyRevision === 'string' ? [policyRevision] : []),
          ]
        }),
        items,
      ])
      const page = toolSearchPage(items, args, binding, key, installationId)
      authority(context)

      return page
    },
    async describe(context: ConsumerToolAuthority, input: unknown, signal: AbortSignal) {
      const parsed = targetSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidToolInput()
      }

      const { connectionId, toolId } = parsed.data

      if (connectionId === builtInPatchbayConnection.id) {
        if (toolId === connectionInventoryTool.toolId) {
          authority(context)

          return connectionInventoryTool
        }

        const authorization = shortcutAuthority(context)
        const definitions = 'groupId' in authorization ? shortcutTools : humanShortcutTools
        const tool = definitions.find((item) => item.toolId === toolId)

        if (!tool) {
          throw toolUnavailable()
        }

        const { summary: _summary, ...definition } = tool

        return {
          ...definition,
          classification: { value: 'read-only', provenance: 'release' },
          untrusted: false,
        }
      }

      permitted(context, connectionId, toolId, false)
      await refresh(context, connectionId, signal, toolId)
      const { saved, tool } = permitted(context, connectionId, toolId)
      const definition = definitionSchema.parse(JSON.parse(tool?.definition ?? 'null'))
      const responseSchemas =
        saved.adapter === 'openapi'
          ? openapiResponsesSchema.parse(definition.openapi).responses
          : undefined

      return {
        connectionId,
        connectionName: saved.name,
        ...connectionWorkspaceLabel(saved.workspaceId),
        providerName: saved.providerName,
        toolId,
        toolName: definition.name,
        definitionFingerprint: tool?.fingerprint,
        description: definition.description ?? '',
        inputSchema: definition.inputSchema,
        ...(definition.outputSchema === undefined ? {} : { outputSchema: definition.outputSchema }),
        ...(responseSchemas === undefined ? {} : { responseSchemas }),
        classification: tool
          ? effectiveClassification(tool, saved.workspaceId ? 'workspace-review' : 'owner')
          : { value: 'unknown', provenance: 'unreviewed' },
        untrusted: true,
      }
    },
    async call(
      context: ConsumerToolAuthority,
      input: unknown,
      signal: AbortSignal,
      deadline: number,
      assertLive: () => void,
      markDispatched: () => void,
      identify?: (call: WorkspaceCall) => void,
    ) {
      const parsed = callSchema.safeParse(input)

      if (!parsed.success) {
        throw invalidToolInput()
      }

      const args = parsed.data

      if (args.connectionId === builtInPatchbayConnection.id) {
        const value = await consumer.coordinator.run(() => {
          if (args.toolId === connectionInventoryTool.toolId) {
            authority(context)
            assertLive()
            if (args.definitionFingerprint !== connectionInventoryTool.definitionFingerprint) {
              throw toolDefinitionChanged()
            }

            const input = connectionInventoryInputSchema.safeParse(args.arguments)
            if (!input.success) {
              throw invalidToolInput()
            }

            return listConnections(context, input.data)
          }

          const authorization = shortcutAuthority(context)
          assertLive()
          const definitions = 'groupId' in authorization ? shortcutTools : humanShortcutTools
          const tool = definitions.find((item) => item.toolId === args.toolId)

          if (!tool) {
            throw toolUnavailable()
          }

          if (tool.definitionFingerprint !== args.definitionFingerprint) {
            throw toolDefinitionChanged()
          }

          const scope = shortcutCatalogScope(context, authorization)

          if (tool.toolId === builtInPatchbayConnection.shortcutGet.id) {
            const input = shortcutGetInput.safeParse(args.arguments)

            if (!input.success) {
              throw invalidToolInput()
            }

            const bundle = shortcuts.get(scope, input.data)

            if (!bundle) {
              throw toolUnavailable()
            }

            shortcutAuthority(context)
            assertLive()

            return bundle
          }

          if (tool.toolId !== builtInPatchbayConnection.shortcutList.id) {
            throw toolUnavailable()
          }

          const input = shortcutListInput.safeParse(args.arguments)

          if (!input.success) {
            throw invalidToolInput()
          }

          const page = shortcuts.list(
            {
              authorizationId: authorization.id,
              resource: authorization.resource,
            },
            scope,
            input.data,
          )
          shortcutAuthority(context)
          assertLive()

          return page
        })

        return { kind: 'first-party' as const, value }
      }

      permitted(context, args.connectionId, args.toolId, false)
      const discoveryDeadline = Date.now() + 10_000
      const prepared = await refresh(context, args.connectionId, signal, args.toolId)
      const { tool, policyRevision } = permitted(context, args.connectionId, args.toolId)

      if (tool?.fingerprint !== args.definitionFingerprint) {
        throw toolDefinitionChanged()
      }

      const definition = definitionSchema.parse(JSON.parse(tool.definition ?? 'null'))
      await validateToolValue(
        definition,
        args.arguments,
        false,
        signal,
        prepared.settings.adapter === 'openapi' ? 'openapi' : 'remote-mcp',
      )
      const route = credentialRoute(prepared.saved, tool.credentialId)
      const routeSettings = tool.credentialId ? scopedSettings(route) : prepared.settings
      const routeSecret =
        tool.credentialId && route.encryptedCredential
          ? await secrets.decrypt(route, route.encryptedCredential)
          : prepared.secret
      const assertRoute = () => {
        const current = permitted(context, args.connectionId, args.toolId)
        const currentRoute = credentialRoute(current.saved, tool.credentialId)

        if (
          current.tool?.credentialId !== tool.credentialId ||
          currentRoute.credentialGeneration !== route.credentialGeneration ||
          currentRoute.credentialRevision !== route.credentialRevision ||
          currentRoute.credentialStatus !== 'ready'
        ) {
          throw toolDefinitionChanged()
        }
      }
      const actor = identify && authority(context)
      if (actor && 'workspaceId' in actor && prepared.saved.workspaceId) {
        identify?.({
          workspaceId: prepared.saved.workspaceId,
          userId: 'userId' in actor ? actor.userId : null,
          actor:
            'botName' in actor
              ? actor.botName
              : (db
                  .select({ name: collaborativeUser.name })
                  .from(collaborativeUser)
                  .where(eq(collaborativeUser.id, actor.userId))
                  .get()?.name ?? 'Workspace member'),
          ...('userId' in actor && { clientId: actor.clientId, clientLabel: actor.label }),
          connection: prepared.saved.name,
          tool: tool.name,
        })
      }
      const [error, result] = await tryCatch(() => {
        const invoke =
          prepared.saved.adapter === 'openapi'
            ? invokeOpenapiTool
            : prepared.saved.adapter === 'slack-browser'
              ? (
                  ...input: Required<Parameters<typeof invokeRemoteTool>> extends [
                    ...infer Input,
                    unknown,
                  ]
                    ? Input
                    : never
                ) => {
                  return invokeSlackTool(...input, slackDevelopment)
                }
              : invokeRemoteTool

        return invoke(
          routeSettings,
          routeSecret,
          definition,
          args.arguments,
          signal,
          deadline,
          discoveryDeadline,
          () => {
            assertRoute()
            const current = permitted(context, args.connectionId, args.toolId)

            if (
              current.saved.revision !== prepared.saved.revision ||
              current.saved.targetRevision !== prepared.saved.targetRevision ||
              current.saved.credentialRevision !== prepared.saved.credentialRevision ||
              current.saved.oauthRefreshPending ||
              current.saved.credentialGeneration !== prepared.saved.credentialGeneration
            ) {
              throw toolDefinitionChanged()
            }

            assertLive()
          },
          (start) => {
            return consumer.coordinator
              .run(() => {
                assertRoute()
                const current = permitted(context, args.connectionId, args.toolId)

                if (
                  current.saved.targetRevision !== prepared.saved.targetRevision ||
                  current.saved.credentialRevision !== prepared.saved.credentialRevision ||
                  current.saved.oauthRefreshPending ||
                  current.saved.credentialGeneration !== prepared.saved.credentialGeneration ||
                  current.saved.revision !== prepared.saved.revision ||
                  current.tool?.observationRevision !== tool.observationRevision ||
                  current.tool.classificationRevision !== tool.classificationRevision ||
                  current.policyRevision !== policyRevision
                ) {
                  throw toolDefinitionChanged()
                }

                work.assertAdmission()
                assertLive()
                markDispatched()

                return { response: start() }
              })
              .then((value) => value.response)
          },
        )
      })

      if (error) {
        await persistCredentialRejection(error, prepared.saved, prepared.saved, tool.credentialId)

        throw error
      }

      return { kind: 'upstream' as const, value: result }
    },
  }
  function runCall(
    context: ConsumerToolAuthority,
    input: unknown,
    signal: AbortSignal,
    identify?: (call: WorkspaceCall) => void,
  ) {
    return execution.run(context.authorizationId, signal, (live) => {
      return operations.call(
        context,
        input,
        live.signal,
        live.deadline,
        live.assertCurrent,
        live.markDispatched,
        identify,
      )
    })
  }

  return {
    recentActivity,
    assertAuthority: authority,
    closeAdmission: execution.closeAdmission,
    abortAll: execution.abortAll,
    search(context: ConsumerToolAuthority, input: unknown, signal: AbortSignal) {
      authority(context)

      return execution.run(context.authorizationId, signal, (live) => {
        return operations.search(context, input, live.signal)
      })
    },
    describe(context: ConsumerToolAuthority, input: unknown, signal: AbortSignal) {
      authority(context)

      return execution.run(context.authorizationId, signal, (live) => {
        return operations.describe(context, input, live.signal)
      })
    },
    async call(
      context: ConsumerToolAuthority,
      input: unknown,
      signal: AbortSignal,
      clientMetadata: z.input<typeof activityClientMetadataSchema> = {},
    ) {
      if (userClients) {
        authority(context)

        return recentActivity.observe(clientMetadata, (identify) => {
          return runCall(context, input, signal, identify)
        })
      }

      const releaseCompletion = work.reserveCompletion()
      try {
        const authorization = groupAuthority(context)
        const client = activityClientMetadataSchema.parse(clientMetadata)
        const target = z.object({ connectionId: z.uuid(), toolId: z.uuid() }).safeParse(input)
        // Resolve display metadata only through the same verified permission check.
        // Guessed/unavailable IDs never trigger a broader catalog lookup.
        const [targetError, savedTarget] = await tryCatch(() => {
          if (!target.success) {
            return null
          }

          const { connectionId, toolId } = target.data

          if (connectionId === builtInPatchbayConnection.id) {
            if (toolId === connectionInventoryTool.toolId) {
              return connectionInventoryTool
            }

            return shortcutTools.find((item) => item.toolId === toolId)
          }

          const { saved, tool } = permitted(context, connectionId, toolId)

          return { connectionName: saved.name, toolName: tool?.name }
        })
        const groupName = consumer.currentGroup(authorization.groupId)?.name ?? null
        const startedAt = Date.now()
        const [error, result] = await tryCatch(() => {
          return runCall(context, input, signal)
        })
        const code = error && isOperationError(error) ? error.code : error ? 'INTERNAL_ERROR' : null
        const resolvedTarget = !targetError && code !== 'TOOL_UNAVAILABLE' ? savedTarget : null
        const uncertain =
          error !== null && 'mayHaveExecuted' in error && error.mayHaveExecuted === true
        const correlationId =
          error && 'correlationId' in error && typeof error.correlationId === 'string'
            ? error.correlationId
            : randomUUID()
        const [outcomeError] = await tryCatch(() => {
          return work.completeActivity(() => {
            db.transaction(() => {
              pruneActivity(db)
              db.insert(toolCallOutcome)
                .values({
                  id: correlationId,
                  startedAt,
                  groupId: authorization.groupId,
                  authorizationId: authorization.id,
                  groupName,
                  clientLabel: authorization.label,
                  ...client,
                  connectionId: target.success ? target.data.connectionId : null,
                  connectionName: resolvedTarget?.connectionName ?? null,
                  toolId: target.success ? target.data.toolId : null,
                  toolName: resolvedTarget?.toolName ?? null,
                  code,
                  durationMs: Math.max(0, Date.now() - startedAt),
                  mayHaveExecuted: uncertain,
                  outcome: uncertain
                    ? 'unknown-after-dispatch'
                    : code === 'CALL_CANCELLED'
                      ? 'cancelled'
                      : code === 'CALL_TIMEOUT'
                        ? 'timed-out'
                        : code &&
                            [
                              'TOOL_UNAVAILABLE',
                              'INPUT_INVALID',
                              'TOOL_DEFINITION_CHANGED',
                              'SKILL_CATALOG_CHANGED',
                              'SKILL_REVISION_CHANGED',
                              'SERVER_BUSY',
                              'SERVER_STOPPING',
                              'BACKUP_BUSY',
                            ].includes(code)
                          ? 'denied'
                          : error
                            ? 'provider-error'
                            : result.kind === 'upstream' && result.value.isError
                              ? 'tool-error'
                              : 'success',
                })
                .run()
            })
          })
        })

        if (outcomeError) {
          const firstParty =
            target.success && target.data.connectionId === builtInPatchbayConnection.id
          const message = firstParty
            ? 'Call metadata could not be saved.'
            : 'Call metadata could not be saved. Inspect provider state before retrying.'

          throw Object.assign(new OperationError('INTERNAL_ERROR', message), {
            correlationId,
            mayHaveExecuted: !firstParty && (uncertain || error === null),
          })
        }

        if (error) {
          throw Object.assign(error, { correlationId })
        }

        return result
      } finally {
        releaseCompletion()
      }
    },
  }
}
export function toolDefinitionChanged() {
  return new OperationError(
    'TOOL_DEFINITION_CHANGED',
    "This tool's definition changed. Describe it again before making a new call.",
  )
}
