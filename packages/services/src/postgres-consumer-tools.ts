import { randomUUID } from 'node:crypto'
import {
  type activityClientMetadataSchema,
  builtInPatchbayConnection,
  connectionInventoryInputSchema,
  personalWorkspaceName,
  toolCallSchema,
  toolSearchSchema,
  toolTargetSchema,
} from '@patchbay/contracts'
import { isOperationError, tryCatch } from '@patchbay/utils'
import { and, eq, gt, inArray, lt, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type { BackupFence } from './backup-fence.js'
import { searchBuiltInConnectionTools } from './built-in-connection-tools.js'
import {
  type ConnectionInventoryInput,
  connectionInventoryPage,
  connectionInventorySearchItem,
  connectionInventoryTool,
  type InventoryConnection,
  isConnectionInventoryBootstrap,
} from './connection-inventory.js'
import { connectionSecretStore } from './connection-secret.js'
import { connectionSettings } from './connection-settings.js'
import { dispatchUnderConsumerAuthority } from './consumer-coordinator.js'
import {
  type ConsumerToolAuthority,
  definitionSchema,
  invalidToolInput,
  openapiResponsesSchema,
  toolDefinitionChanged,
  toolUnavailable,
} from './consumer-tools.js'
import { gmailWriteArguments } from './gmail-invocation.js'
import { invokeOpenapiTool } from './openapi-invocation.js'
import { currentPostgresBotGrants } from './postgres-bot-grants.js'
import {
  assertConnectionReady,
  assertSupportedConnection,
  connectionPaused,
  installObservation,
  observedTools,
  rejectCredential,
  sameConnectionBinding,
} from './postgres-connection-state.js'
import type { PostgresDatabase } from './postgres-database.js'
import { currentMemberGrants } from './postgres-member-grants.js'
import { postgresConnectionRepair } from './postgres-recovery-state.js'
import {
  collaborativeOrganization,
  collaborativeUser,
  connection,
  connectionTool,
  consumerAttempt,
  workspace,
} from './postgres-schema.js'
import type { PostgresUpstreamCredentials } from './postgres-upstream-credentials.js'
import type { PostgresUserClients } from './postgres-user-clients.js'
import type { createPostgresWorkspaceBots } from './postgres-workspace-bots.js'
import { gmailApiBaseUrl, gmailReadWriteAppId } from './provider-definitions/gmail-read-write.js'
import { discoverRemoteTools } from './remote-mcp.js'
import {
  assertToolAttemptLimit,
  assertToolConcurrency,
  createToolExecution,
  toolAttemptWindowMs,
} from './tool-execution.js'
import { invokeRemoteTool } from './tool-invocation.js'
import { effectiveClassification, effectiveToolPolicy } from './tool-policy.js'
import { prepareOpenapi, validateToolValue } from './tool-preparation.js'
import { toolSearchPage } from './tool-search-page.js'
import { createWorkspaceActivity } from './workspace-activity.js'

type Connection = typeof connection.$inferSelect
type Tool = typeof connectionTool.$inferSelect
type Binding = NonNullable<
  Awaited<
    ReturnType<
      PostgresUserClients['binding'] | ReturnType<typeof createPostgresWorkspaceBots>['binding']
    >
  >
>

export function createPostgresConsumerTools(
  storage: PostgresDatabase,
  key: Buffer,
  installationId: string,
  clients: PostgresUserClients,
  work: BackupFence,
  oauthCredentials: PostgresUpstreamCredentials,
  bots: ReturnType<typeof createPostgresWorkspaceBots>,
) {
  const recentActivity = createWorkspaceActivity((id) => clients.records.get('Client', id))
  const { coordinator } = clients
  const secrets = connectionSecretStore(key, installationId)
  const execution = createToolExecution(
    async (id, authorizationId) => {
      // Database time gives all app processes the same expiry for interrupted calls.
      const clock = sql`floor(extract(epoch from statement_timestamp()) * 1000)::bigint`
      const purposes = inArray(consumerAttempt.purpose, ['tool-call', 'tool-active'])
      const cutoff = sql`${clock} - ${toolAttemptWindowMs}::bigint`
      const reservationId = randomUUID()
      await storage.transaction(async (db) => {
        const recent = await db
          .select({ peer: consumerAttempt.peer, purpose: consumerAttempt.purpose })
          .from(consumerAttempt)
          .where(and(purposes, gt(consumerAttempt.attemptedAt, cutoff)))
        const active = recent.filter((attempt) => attempt.purpose === 'tool-active')
        assertToolConcurrency(
          active.length,
          active.filter((attempt) => attempt.peer === authorizationId).length,
        )
        assertToolAttemptLimit(
          recent.filter((attempt) => attempt.purpose === 'tool-call'),
          authorizationId,
        )
        await db
          .delete(consumerAttempt)
          .where(and(purposes, lt(consumerAttempt.attemptedAt, cutoff)))
        await db.insert(consumerAttempt).values([
          { id, purpose: 'tool-call', peer: authorizationId, attemptedAt: clock },
          { id: reservationId, purpose: 'tool-active', peer: authorizationId, attemptedAt: clock },
        ])
      })
      return async () => {
        await storage.run((db) => {
          return db.delete(consumerAttempt).where(eq(consumerAttempt.id, reservationId))
        })
      }
    },
    coordinator,
    work,
  )

  async function assertAuthority(context: ConsumerToolAuthority) {
    if (context.kind === 'bot') {
      const saved = await bots.binding(context.authorizationId)
      if (!saved) {
        throw toolUnavailable()
      }

      assertAuthorizationTime(context, saved.expiresAt)

      return saved
    }

    const saved = await clients.binding(context.authorizationId)
    if (!saved || saved.clientId !== context.clientId || saved.resource !== context.resource) {
      throw toolUnavailable()
    }

    assertAuthorizationTime(context, saved.expiresAt)

    return saved
  }

  function assertAuthorizationTime(
    context: ConsumerToolAuthority,
    authorizationExpiry: number | null,
  ) {
    const now = Date.now()
    if (
      (authorizationExpiry !== null && authorizationExpiry <= now) ||
      (context.kind !== 'bot' &&
        (!Number.isFinite(context.expiresAt) || context.expiresAt * 1000 <= now))
    ) {
      throw toolUnavailable()
    }
  }

  async function connectionGrant(
    db: NodePgDatabase,
    auth: Binding,
    saved: Connection,
    workspaceId: string,
  ) {
    if ('botId' in auth) {
      const [current] = await currentPostgresBotGrants(db, auth, saved.id)
      if (!current) {
        throw toolUnavailable()
      }

      return { grant: current.grant, clientSelections: undefined }
    }

    const clientSelections = auth.connectionGrants?.[saved.id]
    if (auth.connectionGrants && !clientSelections) {
      throw toolUnavailable()
    }

    const [current] =
      workspaceId === auth.workspaceId ? [] : await currentMemberGrants(db, auth.userId, saved.id)
    if (
      (!current && workspaceId !== auth.workspaceId) ||
      (!auth.connectionGrants && !(await clients.selectedWorkspace(auth, workspaceId)))
    ) {
      throw toolUnavailable()
    }

    return { grant: current?.grant, clientSelections }
  }

  async function readConsumerConnectionAccess(db: NodePgDatabase, auth: Binding, id: string) {
    const [saved] = await db.select().from(connection).where(eq(connection.id, id))
    if (!saved?.workspaceId) {
      throw toolUnavailable()
    }

    const workspaceId = saved.workspaceId
    const { grant, clientSelections } = await connectionGrant(db, auth, saved, workspaceId)

    const recovery = await postgresConnectionRepair(db, saved.id)
    if (recovery && recovery.state !== 'repaired') {
      throw toolUnavailable()
    }

    const paused = await connectionPaused(db, saved)
    if (paused) {
      throw toolUnavailable()
    }

    assertSupportedConnection(saved)
    const mode = grant?.mode ?? 'all'
    const allowed = (tool: Tool) => {
      return (
        (!clientSelections ||
          effectiveToolPolicy('selected', tool, clientSelections[tool.id]).allowed) &&
        effectiveToolPolicy(mode, tool, grant?.selections[tool.id]).allowed
      )
    }

    return {
      saved,
      workspaceId,
      restricted: !!clientSelections || mode !== 'all',
      policyRevision: grant?.revision,
      allowed,
    }
  }

  async function searchInventory(db: NodePgDatabase, auth: Binding, id: string) {
    const access = await readConsumerConnectionAccess(db, auth, id)
    const tools = await observedTools(db, id)
    if (access.restricted && !tools.some(access.allowed)) {
      throw toolUnavailable()
    }

    return { ...access, tools }
  }

  // All accesses run inside the coordinator. The storage transaction is a short
  // local snapshot, released before remote work begins.
  function read(
    context: ConsumerToolAuthority,
    id: string,
    toolId?: string,
    requireDefinition = true,
  ) {
    return storage.transaction(async (db) => {
      const auth = await assertAuthority(context)
      const access = await readConsumerConnectionAccess(db, auth, id)
      let tool: Tool | undefined
      if (toolId) {
        const [candidate] = await db
          .select()
          .from(connectionTool)
          .where(and(eq(connectionTool.id, toolId), eq(connectionTool.connectionId, id)))
        const mustAllow =
          requireDefinition || access.policyRevision !== undefined || access.restricted
        if (!candidate || (mustAllow && !access.allowed(candidate))) {
          throw toolUnavailable()
        }
        tool = candidate
      } else if (access.restricted) {
        const tools = await observedTools(db, id)
        if (!tools.some(access.allowed)) {
          throw toolUnavailable()
        }
      }

      await assertConnectionReady(db, access.saved)
      assertAuthorizationTime(context, auth.expiresAt)

      return {
        ...access,
        tool,
        authorizationExpiry: auth.expiresAt,
        actor: auth,
      }
    })
  }

  function dispatch(check: () => Promise<void>, start: () => Promise<Response>) {
    return dispatchUnderConsumerAuthority(
      coordinator,
      async () => {
        await check()
        storage.ownershipLost.throwIfAborted()
      },
      start,
    )
  }

  async function persistRejection(error: Error, saved: Connection) {
    if (isOperationError(error) && error.code === 'CONNECTION_REAUTH_REQUIRED') {
      await work.beforeCredentialCompletion()
      await coordinator.run(() => storage.run((db) => rejectCredential(db, saved)))
    }
  }

  async function refresh(
    context: ConsumerToolAuthority,
    id: string,
    signal: AbortSignal,
    toolId?: string,
  ) {
    const readCredential = async () => (await read(context, id, toolId, false)).saved
    const initial = await coordinator.run(readCredential)
    const oauth =
      initial.credentialType === 'oauth'
        ? await oauthCredentials.acquire(readCredential, signal)
        : undefined
    const saved = oauth?.saved ?? initial
    const settings = connectionSettings(saved)
    const secret =
      oauth?.secret ??
      (saved.encryptedCredential ? await secrets.decrypt(saved, saved.encryptedCredential) : null)
    const discoverySignal = AbortSignal.any([signal, AbortSignal.timeout(10_000)])
    const check = async () => {
      const current = await read(context, id, toolId, false)
      if (!sameConnectionBinding(current.saved, saved)) {
        throw toolDefinitionChanged()
      }
      assertAuthorizationTime(context, current.authorizationExpiry)
      discoverySignal.throwIfAborted()
    }
    const [error, tools] = await tryCatch(() => {
      if (saved.adapter === 'openapi' && saved.openapiDocument !== null) {
        return prepareOpenapi(
          saved.openapiDocument,
          settings,
          saved.targetRevision,
          discoverySignal,
          oauth?.profile,
        )
      }

      return discoverRemoteTools(
        settings,
        secret,
        saved.targetRevision,
        discoverySignal,
        () => discoverySignal.throwIfAborted(),
        undefined,
        (start) => dispatch(check, start),
      )
    })
    if (error) {
      await persistRejection(error, saved)
      throw error
    }

    await coordinator.run(async () => {
      await check()
      await storage.transaction((db) => installObservation(db, id, tools))
    })

    return { saved, settings, secret }
  }

  async function workspaceName(db: NodePgDatabase, id: string) {
    const [scope] = await db
      .select({ personal: workspace.personalOwnerId, name: collaborativeOrganization.name })
      .from(workspace)
      .leftJoin(
        collaborativeOrganization,
        eq(workspace.organizationId, collaborativeOrganization.id),
      )
      .where(eq(workspace.id, id))

    return scope?.personal ? personalWorkspaceName : (scope?.name ?? undefined)
  }

  async function grantedConnections(db: NodePgDatabase, auth: Binding) {
    if ('botId' in auth) {
      const rows = await currentPostgresBotGrants(db, auth)

      return rows.map(({ grant }) => ({ id: grant.connectionId }))
    }

    if (auth.connectionGrants) {
      return Object.keys(auth.connectionGrants).map((id) => ({ id }))
    }

    const personal = await db
      .select({ id: connection.id })
      .from(connection)
      .where(eq(connection.workspaceId, auth.workspaceId))
    const shared = await currentMemberGrants(db, auth.userId)

    return [...personal, ...shared.map(({ grant }) => ({ id: grant.connectionId }))]
  }

  function listConnections(
    context: ConsumerToolAuthority,
    args: ConnectionInventoryInput,
    assertCurrent: () => void,
  ) {
    return coordinator.run(() => {
      return storage.transaction(async (db) => {
        const auth = await assertAuthority(context)
        const candidates = await grantedConnections(db, auth)
        const connections: InventoryConnection[] = []

        for (const { id } of candidates) {
          assertCurrent()
          const [error, access] = await tryCatch(() => readConsumerConnectionAccess(db, auth, id))
          if (error) {
            if (isOperationError(error) && error.code === 'TOOL_UNAVAILABLE') {
              continue
            }
            throw error
          }

          const label = await workspaceName(db, access.workspaceId)
          connections.push({
            connectionId: id,
            connectionName: access.saved.name,
            providerName: access.saved.providerName,
            workspaceName: label,
          })
        }

        const page = connectionInventoryPage(connections, args, context, key, installationId)
        assertAuthorizationTime(context, auth.expiresAt)
        assertCurrent()

        return page
      })
    })
  }

  async function activityActor(actor: Binding) {
    if ('botId' in actor) {
      return { userId: null, actor: actor.botName }
    }

    const [saved] = await storage.run((db) => {
      return db
        .select({ name: collaborativeUser.name })
        .from(collaborativeUser)
        .where(eq(collaborativeUser.id, actor.userId))
    })

    return {
      userId: actor.userId,
      actor: saved?.name ?? 'Workspace member',
      clientId: actor.clientId,
      clientLabel: actor.label,
    }
  }

  return {
    recentActivity,
    assertAuthority,
    closeAdmission: execution.closeAdmission,
    abortAll: execution.abortAll,
    search(context: ConsumerToolAuthority, input: unknown, signal: AbortSignal) {
      const parsed = toolSearchSchema.safeParse(input)
      if (!parsed.success) {
        throw invalidToolInput()
      }

      const args = parsed.data
      return execution.run(context.authorizationId, signal, async (live) => {
        if (args.kind === 'connections') {
          return listConnections(context, args, live.assertCurrent)
        }

        if (args.kind === 'built-in-tools') {
          return coordinator.run(async () => {
            await assertAuthority(context)
            live.assertCurrent()

            return searchBuiltInConnectionTools('hosted', args, context, key, installationId)
          })
        }

        const inventoryBootstrap = isConnectionInventoryBootstrap(args)
        if (inventoryBootstrap || args.connectionId === builtInPatchbayConnection.id) {
          return coordinator.run(async () => {
            await assertAuthority(context)
            const item = connectionInventorySearchItem
            const query = args.query?.toLowerCase() ?? ''
            const matches = [item.connectionName, item.toolName, item.description].some((value) => {
              return value.toLowerCase().includes(query)
            })
            const items = inventoryBootstrap || matches ? [item] : []
            const binding = JSON.stringify([
              context.authorizationId,
              context.resource,
              query,
              items,
            ])
            live.assertCurrent()

            return toolSearchPage(items, args, binding, key, installationId)
          })
        }

        const connections = await coordinator.run(() =>
          storage.transaction(async (db) => {
            const auth = await assertAuthority(context)
            return grantedConnections(db, auth)
          }),
        )
        if (args.connectionId && !connections.some(({ id }) => id === args.connectionId)) {
          throw toolUnavailable()
        }
        const discovered: string[] = []
        const rejected = new Map<string, Error>()
        for (const { id } of connections) {
          if (args.connectionId && id !== args.connectionId) {
            continue
          }
          const [error] = await tryCatch(() => refresh(context, id, live.signal))
          if (!error) {
            discovered.push(id)
          } else if (args.connectionId || !isOperationError(error)) {
            throw error
          } else if (error.code === 'CONNECTION_REAUTH_REQUIRED') {
            rejected.set(id, error)
          } else if (error.code !== 'TOOL_UNAVAILABLE') {
            throw error
          }
        }

        return coordinator.run(() =>
          storage.transaction(async (db) => {
            const auth = await assertAuthority(context)
            const items = []
            const revisions = []
            for (const id of discovered) {
              const [error, access] = await tryCatch(() => searchInventory(db, auth, id))
              if (error) {
                if (
                  !args.connectionId &&
                  isOperationError(error) &&
                  error.code === 'TOOL_UNAVAILABLE'
                ) {
                  continue
                }
                throw error
              }

              const { saved, workspaceId, allowed, policyRevision, tools } = access
              await assertConnectionReady(db, saved)
              const label = await workspaceName(db, workspaceId)
              revisions.push([
                id,
                saved.revision,
                policyRevision,
                tools.map((tool) => [
                  tool.id,
                  tool.observationRevision,
                  tool.classificationRevision,
                  tool.available,
                ]),
              ])
              for (const tool of tools.filter(allowed)) {
                const definition = definitionSchema.parse(JSON.parse(tool.definition ?? 'null'))
                const query = (args.query ?? '').toLowerCase()
                if (
                  [
                    saved.name,
                    saved.providerName,
                    tool.name,
                    definition.title ?? '',
                    definition.description ?? '',
                  ].some((source) => source.toLowerCase().includes(query))
                ) {
                  items.push({
                    connectionId: id,
                    connectionName: saved.name,
                    workspaceName: label,
                    providerName: saved.providerName,
                    toolId: tool.id,
                    toolName: tool.name,
                    description: (definition.description ?? '').slice(0, 300),
                    definitionFingerprint: tool.fingerprint,
                  })
                }
              }
            }
            if (!revisions.length) {
              for (const [id, error] of rejected) {
                const [unavailable] = await tryCatch(() => searchInventory(db, auth, id))
                if (!unavailable) {
                  throw error
                }
                if (!isOperationError(unavailable) || unavailable.code !== 'TOOL_UNAVAILABLE') {
                  throw unavailable
                }
              }
            }

            items.sort(
              (a, b) =>
                a.connectionId.localeCompare(b.connectionId) || a.toolId.localeCompare(b.toolId),
            )
            revisions.sort(([a], [b]) => String(a).localeCompare(String(b)))
            const binding = JSON.stringify([
              auth.id,
              context.resource,
              args.query,
              args.connectionId,
              args.limit,
              revisions,
              items,
            ])
            assertAuthorizationTime(context, auth.expiresAt)
            live.assertCurrent()
            return toolSearchPage(items, args, binding, key, installationId)
          }),
        )
      })
    },
    describe(context: ConsumerToolAuthority, input: unknown, signal: AbortSignal) {
      const parsed = toolTargetSchema.safeParse(input)
      if (!parsed.success) {
        throw invalidToolInput()
      }

      const { connectionId, toolId } = parsed.data
      return execution.run(context.authorizationId, signal, async ({ signal, assertCurrent }) => {
        if (connectionId === builtInPatchbayConnection.id) {
          await assertAuthority(context)
          if (toolId !== connectionInventoryTool.toolId) {
            throw toolUnavailable()
          }

          assertCurrent()

          return connectionInventoryTool
        }

        await refresh(context, connectionId, signal, toolId)

        return coordinator.run(async () => {
          const { saved, tool, workspaceId, authorizationExpiry } = await read(
            context,
            connectionId,
            toolId,
          )
          if (!tool) {
            throw toolUnavailable()
          }
          const definition = definitionSchema.parse(JSON.parse(tool.definition ?? 'null'))
          const label = await storage.run((db) => workspaceName(db, workspaceId))
          assertAuthorizationTime(context, authorizationExpiry)
          assertCurrent()
          return {
            connectionId,
            connectionName: saved.name,
            workspaceName: label,
            providerName: saved.providerName,
            toolId,
            toolName: tool.name,
            definitionFingerprint: tool.fingerprint,
            description: definition.description ?? '',
            inputSchema: definition.inputSchema,
            ...(definition.outputSchema === undefined
              ? {}
              : { outputSchema: definition.outputSchema }),
            ...(saved.adapter === 'openapi' && {
              responseSchemas: openapiResponsesSchema.parse(definition.openapi).responses,
            }),
            classification: effectiveClassification(tool, 'workspace-review'),
            untrusted: true,
          }
        })
      })
    },
    call(
      context: ConsumerToolAuthority,
      input: unknown,
      signal: AbortSignal,
      clientMetadata: typeof activityClientMetadataSchema._input = {},
    ) {
      const parsed = toolCallSchema.safeParse(input)
      if (!parsed.success) {
        throw invalidToolInput()
      }
      const args = parsed.data
      if (args.connectionId === builtInPatchbayConnection.id) {
        return execution.run(context.authorizationId, signal, async ({ assertCurrent }) => {
          await assertAuthority(context)
          if (args.toolId !== connectionInventoryTool.toolId) {
            throw toolUnavailable()
          }
          if (args.definitionFingerprint !== connectionInventoryTool.definitionFingerprint) {
            throw toolDefinitionChanged()
          }

          const input = connectionInventoryInputSchema.safeParse(args.arguments)
          if (!input.success) {
            throw invalidToolInput()
          }

          const value = await listConnections(context, input.data, assertCurrent)

          return { kind: 'first-party' as const, value }
        })
      }

      return recentActivity.observe(clientMetadata, (identify) => {
        return execution.run(context.authorizationId, signal, async (live) => {
          const discoveryDeadline = Date.now() + 10_000
          const prepared = await refresh(context, args.connectionId, live.signal, args.toolId)
          const readTarget = () => read(context, args.connectionId, args.toolId)
          const { saved, tool, policyRevision, actor, workspaceId } =
            await coordinator.run(readTarget)
          if (
            !tool ||
            !sameConnectionBinding(saved, prepared.saved) ||
            tool.fingerprint !== args.definitionFingerprint
          ) {
            throw toolDefinitionChanged()
          }
          const definition = definitionSchema.parse(JSON.parse(tool.definition ?? 'null'))
          const adapter = saved.adapter === 'openapi' ? 'openapi' : 'remote-mcp'
          await validateToolValue(definition, args.arguments, false, live.signal, adapter)
          const toolArguments =
            adapter === 'openapi' &&
            saved.endpoint === gmailApiBaseUrl &&
            saved.oauthBinding?.appId === gmailReadWriteAppId
              ? await gmailWriteArguments(definition.name, args.arguments)
              : args.arguments

          const attribution = await activityActor(actor)
          identify({
            workspaceId,
            ...attribution,
            connection: saved.name,
            tool: tool.name,
          })
          const check = async () => {
            const current = await readTarget()
            if (
              !sameConnectionBinding(current.saved, saved) ||
              current.tool?.observationRevision !== tool.observationRevision ||
              current.tool.classificationRevision !== tool.classificationRevision ||
              current.policyRevision !== policyRevision
            ) {
              throw toolDefinitionChanged()
            }
            assertAuthorizationTime(context, current.authorizationExpiry)
            work.assertAdmission()
            live.assertCurrent()
          }
          const invoke = adapter === 'openapi' ? invokeOpenapiTool : invokeRemoteTool
          const [error, value] = await tryCatch(() =>
            invoke(
              prepared.settings,
              prepared.secret,
              definition,
              toolArguments,
              live.signal,
              live.deadline,
              discoveryDeadline,
              live.assertCurrent,
              (start) =>
                dispatch(check, () => {
                  live.markDispatched()
                  return start()
                }),
              (start) => dispatch(check, start),
            ),
          )
          if (error) {
            await persistRejection(error, saved)
            throw error
          }

          return { kind: 'upstream' as const, value }
        })
      })
    },
  }
}
