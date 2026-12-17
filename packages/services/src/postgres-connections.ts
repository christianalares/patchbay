import {
  bundledOAuthBindingSchema,
  bundledOAuthCreateSchema,
  bundledOpenapiCreateSchema,
  type ConnectionSettings,
  connectionEditSchema,
  connectionIdSchema,
  connectionSettingsSchema,
  gmailAttachmentPath,
  gmailAttachmentToolName,
  personalShortcutPrefix,
  restoreWorkspaceConnectionReviewSchema,
} from '@patchbay/contracts'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { and, eq, isNotNull, ne } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { z } from 'zod'
import {
  bundledWorkspaceApps,
  bundledWorkspaceOAuth,
  bundledWorkspaceOpenapi,
  bundledWorkspaceProviderId,
} from './catalog-seed.js'
import { canonical, digest } from './catalog-validation.js'
import { connectionSecretStore } from './connection-secret.js'
import {
  configureConnection,
  connectionSettings,
  connectionSummary,
  inputInvalid,
} from './connection-settings.js'
import { connectionShortcutNameConflict, scopedShortcutName } from './connection-shortcut-name.js'
import {
  type createConsumerCoordinator,
  dispatchUnderConsumerAuthority,
} from './consumer-coordinator.js'
import { customMcpAppId, discoverCustomMcpOAuth } from './custom-mcp-oauth.js'
import { postgresUpstreamOAuthCallback } from './oauth-guidance.js'
import { type PostgresWorkspaceAuthority, requireWorkspaceAccess } from './postgres-auth.js'
import {
  assertConnectionReady,
  assertSupportedConnection,
  connectionInWorkspace,
  connectionPaused,
  installObservation,
  observedTools,
  rejectCredential,
  sameConnectionBinding,
} from './postgres-connection-state.js'
import type { PostgresDatabase } from './postgres-database.js'
import { currentMemberGrants } from './postgres-member-grants.js'
import {
  postgresConnectionRepair,
  postgresRestoreReport,
  setPostgresConnectionRepair,
} from './postgres-recovery-state.js'
import { connection, workspace } from './postgres-schema.js'
import {
  type PostgresUpstreamCredentials,
  postgresOAuthProfile,
} from './postgres-upstream-credentials.js'
import { gmailDefinition } from './provider-definitions/gmail.js'
import { googleWorkspaceOAuth } from './provider-definitions/google-workspace.js'
import { discoverRemoteTools } from './remote-mcp.js'
import { restoreReviewRequired, workspaceConnectionReviewBinding } from './restore-repairs.js'
import type { ManagedGoogleProviders } from './server-configuration.js'
import {
  bindWorkspaceCredentialProvenance,
  workspaceConnectionPaused,
} from './shared-connection-credentials.js'
import { storageCapabilityUnavailable } from './storage-configuration.js'
import { observedTool } from './tool-policy.js'
import { prepareOpenapi } from './tool-preparation.js'
import { mcpOAuthResource } from './upstream-oauth-profile.js'

type Saved = typeof connection.$inferSelect
const openapiPaths = z.looseObject({ paths: z.record(z.string(), z.unknown()) })

function gmailAttachmentUpdate(saved: Saved) {
  const document = saved.openapiDocument
  if (document === null || bundledWorkspaceProviderId(saved) !== 'gmail') {
    return null
  }

  const parsed = openapiPaths.safeParse(JSON.parse(document))
  if (!parsed.success || Object.hasOwn(parsed.data.paths, gmailAttachmentPath)) {
    return null
  }

  const attachment = gmailDefinition.setups[0].target.document.paths[gmailAttachmentPath]

  return JSON.stringify({
    ...parsed.data,
    paths: { ...parsed.data.paths, [gmailAttachmentPath]: attachment },
  })
}

export function createPostgresConnections(
  storage: PostgresDatabase,
  key: Buffer,
  installationId: string,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  oauthCredentials: PostgresUpstreamCredentials,
  slackClientId?: string,
  managedGoogle?: ManagedGoogleProviders,
) {
  const secrets = connectionSecretStore(key, installationId)
  const stopped = new AbortController()
  let activeProbes = 0

  function beginProbe() {
    if (stopped.signal.aborted || activeProbes >= 2) {
      throw new OperationError(
        'SERVER_BUSY',
        'Connection discovery is busy or stopping. Retry shortly.',
      )
    }

    activeProbes++

    return {
      signal: AbortSignal.any([stopped.signal, storage.ownershipLost, AbortSignal.timeout(10_000)]),
      finish() {
        activeProbes--
      },
    }
  }

  async function summary(db: NodePgDatabase, saved: Saved) {
    const paused = await connectionPaused(db, saved)
    const repair = await postgresConnectionRepair(db, saved.id)

    return connectionSummary(saved, {
      catalog: null,
      bundledProviderId: bundledWorkspaceProviderId(saved),
      paused,
      restoreState: repair?.state ?? null,
    })
  }

  async function editableConnection(
    db: NodePgDatabase,
    authority: PostgresWorkspaceAuthority,
    { id, revision }: Pick<Saved, 'id' | 'revision'>,
  ) {
    await authority.assertWorkspace('manage')
    const existing = await connectionInWorkspace(db, authority.workspaceId, id)
    assertRevision(existing, revision)
    assertSupportedConnection(existing)
    const repair = await postgresConnectionRepair(db, id)

    if (repair?.state === 'review-required') {
      throw restoreReviewRequired()
    }

    return { existing, repair }
  }

  async function discoverOAuth(
    authority: PostgresWorkspaceAuthority,
    settings: ConnectionSettings,
    edit?: Pick<Saved, 'id' | 'revision'>,
  ) {
    if (settings.adapter !== 'remote-mcp' || settings.credential.type !== 'oauth') {
      return null
    }

    const check = async () => {
      if (edit) {
        return storage.transaction((db) => editableConnection(db, authority, edit))
      }

      await authority.assertWorkspace('manage')
    }
    const current = await check()

    if (current) {
      const { existing, repair } = current

      if (
        existing.adapter !== 'remote-mcp' ||
        (existing.oauthBinding && existing.oauthBinding.appId !== customMcpAppId)
      ) {
        return null
      }

      if (
        existing.oauthBinding &&
        existing.endpoint === settings.endpoint &&
        existing.protocolVersion === settings.protocolVersion &&
        (existing.encryptedCredential || repair?.state === 'consent-required')
      ) {
        return null
      }

      if (repair && repair.state !== 'repaired') {
        throw restoreReviewRequired()
      }
    }

    const { signal, finish } = beginProbe()
    try {
      return await discoverCustomMcpOAuth(authority.workspaceId, settings, signal, (start) => {
        return dispatchUnderConsumerAuthority(
          coordinator,
          async () => {
            await check()
          },
          start,
        )
      })
    } finally {
      finish()
    }
  }

  async function configure(
    db: NodePgDatabase,
    authority: PostgresWorkspaceAuthority,
    settings: ConnectionSettings,
    existing?: Saved,
    prepared?: { document?: string | undefined; oauth?: Saved['oauthBinding'] },
  ) {
    const { adapter, credential, endpoint, securityScheme, securitySelections, protocolVersion } =
      settings
    const oauth = credential.type === 'oauth'
    if (
      (!['none', 'bearer', 'header'].includes(credential.type) && !oauth) ||
      (adapter !== 'remote-mcp' && adapter !== 'openapi') ||
      (adapter === 'openapi' && !prepared?.document && existing?.adapter !== 'openapi') ||
      (existing &&
        (existing.adapter === 'openapi' ||
          (existing.oauthBinding && existing.oauthBinding.appId !== customMcpAppId)) &&
        (adapter !== existing.adapter ||
          endpoint !== existing.endpoint ||
          protocolVersion !== existing.protocolVersion ||
          securityScheme !== existing.securityScheme ||
          canonical(securitySelections) !== canonical(existing.securitySelections) ||
          credential.type !== existing.credentialType))
    ) {
      throw storageCapabilityUnavailable()
    }
    const member = await requireWorkspaceAccess(
      storage,
      authority.workspaceId,
      authority.userId,
      'manage',
    )
    if (member && !member.shortcutPrefix) {
      throw new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
    }
    const { saved, targetChanged } = configureConnection(
      settings,
      secrets,
      (name) => {
        return existing?.name === name
          ? existing.shortcutName
          : scopedShortcutName(name, member?.shortcutPrefix ?? personalShortcutPrefix)
      },
      existing,
      authority.workspaceId,
    )
    const [collision] = await db
      .select({ id: connection.id })
      .from(connection)
      .innerJoin(workspace, eq(workspace.id, connection.workspaceId))
      .where(
        and(
          eq(connection.shortcutName, saved.shortcutName),
          ne(connection.id, saved.id),
          member ? isNotNull(workspace.organizationId) : eq(workspace.id, saved.workspaceId ?? ''),
        ),
      )
    if (collision) {
      throw connectionShortcutNameConflict(saved.shortcutName)
    }

    if (credential.type === 'bearer' || credential.type === 'header') {
      if (credential.teamControl && credential.secret === undefined) {
        throw new OperationError(
          'CREDENTIAL_REQUIRED',
          'Supply the credential when confirming independent team control.',
        )
      }
      if (credential.teamControl && !member) {
        throw new OperationError(
          'INPUT_INVALID',
          'Team control can only be confirmed in a Shared Workspace.',
        )
      }
      if (credential.secret !== undefined && member) {
        saved.workspaceCredentialProvenance = bindWorkspaceCredentialProvenance(
          saved,
          null,
          saved.credentialGeneration,
          { issuer: saved.endpoint },
          member.memberId,
          authority.userId,
          credential.teamControl,
        )
        saved.workspaceCredentialPaused = false
      }
    }
    if (credential.type === 'none') {
      saved.workspaceCredentialPaused = false
    }
    if (prepared?.document !== undefined) {
      saved.openapiDocument = prepared.document
    }
    saved.oauthBinding = prepared?.oauth ?? saved.oauthBinding
    if (oauth !== !!saved.oauthBinding) {
      throw storageCapabilityUnavailable()
    }

    return { saved, targetChanged }
  }

  function assertRevision(saved: Saved, revision: number) {
    if (saved.revision !== revision) {
      throw new OperationError(
        'CONNECTION_CHANGED',
        'The Connection changed. Refresh its settings and try again.',
      )
    }
  }

  async function saveEdit(db: NodePgDatabase, saved: Saved, targetChanged: boolean) {
    await db.update(connection).set(saved).where(eq(connection.id, saved.id))
    if (targetChanged) {
      await installObservation(db, saved.id, [])
    }

    return summary(db, saved)
  }

  async function archivedBinding(
    db: NodePgDatabase,
    authority: PostgresWorkspaceAuthority,
    id: string,
  ) {
    await authority.assertWorkspace('manage')
    const saved = await connectionInWorkspace(db, authority.workspaceId, id)
    const repair = await postgresConnectionRepair(db, id)
    if (repair?.state !== 'review-required') {
      return null
    }
    const report = await postgresRestoreReport(db)
    const evidence = repair.workspaceEvidence
    if (
      !report ||
      evidence?.workspaceId !== authority.workspaceId ||
      repair.endpoint !== saved.endpoint ||
      repair.network !== saved.network
    ) {
      throw restoreReviewRequired()
    }

    await requireWorkspaceAccess(storage, authority.workspaceId, authority.userId, 'manage')
    const newCallback = saved.oauthBinding
      ? postgresUpstreamOAuthCallback(
          report.destinationOrigin,
          saved.oauthBinding.setup,
          saved.workspaceId,
          slackClientId,
        )
      : repair.newCallback
    const binding = workspaceConnectionReviewBinding(
      { ...repair, newCallback },
      saved,
      report.exportTime,
    )
    const bindingDigest = digest(
      canonical([
        authority.epoch,
        authority.workspaceId,
        binding,
        saved.protocolVersion,
        saved.credentialType,
        saved.headerName,
        saved.credentialGeneration,
        saved.oauthBinding,
        ...(saved.adapter === 'openapi'
          ? [saved.adapter, saved.securityScheme, saved.securitySelections, saved.openapiDocument]
          : []),
      ]),
    )

    return { ...binding, bindingDigest }
  }

  return {
    async appLibrary(authority: PostgresWorkspaceAuthority) {
      await authority.assertWorkspace('read')

      return bundledWorkspaceApps(!!slackClientId, managedGoogle)
    },
    stop() {
      stopped.abort()
    },
    workspaceConnectionReview(authority: PostgresWorkspaceAuthority, id: string) {
      if (!connectionIdSchema.safeParse({ id }).success) {
        throw inputInvalid()
      }

      return coordinator.run(() => storage.transaction((db) => archivedBinding(db, authority, id)))
    },
    reviewWorkspaceConnection(authority: PostgresWorkspaceAuthority, input: unknown) {
      return coordinator.run(() => {
        return storage.transaction(async (db) => {
          const parsed = restoreWorkspaceConnectionReviewSchema.safeParse(input)
          if (!parsed.success) {
            throw restoreReviewRequired()
          }

          const { id, revision, bindingDigest } = parsed.data
          const review = await archivedBinding(db, authority, id)
          if (review?.revision !== revision || review.bindingDigest !== bindingDigest) {
            throw restoreReviewRequired()
          }

          const updated = await setPostgresConnectionRepair(
            db,
            id,
            'review-required',
            review.category === 'oauth-fresh-consent' ? 'consent-required' : 'test-required',
          )
          if (!updated) {
            throw restoreReviewRequired()
          }

          return { reviewed: true, id }
        })
      })
    },
    list(authority: PostgresWorkspaceAuthority) {
      return coordinator.run(async () => {
        await authority.assertWorkspace('read')
        const saved = await storage.run((db) =>
          db
            .select()
            .from(connection)
            .where(eq(connection.workspaceId, authority.workspaceId))
            .orderBy(connection.id),
        )

        return storage.run(async (db) => {
          const grants = await currentMemberGrants(
            db,
            authority.userId,
            undefined,
            authority.workspaceId,
          )
          const ids = new Set(grants.map((row) => row.grant.connectionId))
          return Promise.all(
            saved.map(async (item) => {
              const connection = await summary(db, item)
              return { ...connection, hasMemberGrant: ids.has(item.id) }
            }),
          )
        })
      })
    },
    inspect(authority: PostgresWorkspaceAuthority, id: string) {
      if (!connectionIdSchema.safeParse({ id }).success) {
        throw inputInvalid()
      }

      return coordinator.run(async () => {
        await authority.assertWorkspace('read')
        return storage.run(async (db) => {
          const saved = await connectionInWorkspace(db, authority.workspaceId, id)
          const details = await summary(db, saved)
          const tools = await observedTools(db, id)
          const [updateError, update] = await tryCatch(() => gmailAttachmentUpdate(saved))

          return {
            ...details,
            gmailAttachmentUpdateAvailable: !updateError && update !== null,
            tools: tools.map(observedTool),
          }
        })
      })
    },
    async create(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = connectionSettingsSchema.safeParse(input)

      if (!parsed.success) {
        throw inputInvalid()
      }

      const settings = parsed.data
      const oauth = await discoverOAuth(authority, settings)

      return coordinator.run(() =>
        storage.transaction(async (db) => {
          await authority.assertWorkspace('manage')
          const { saved } = await configure(db, authority, settings, undefined, { oauth })
          await db.insert(connection).values(saved)

          return summary(db, saved)
        }),
      )
    },
    async createBundledOAuth(authority: PostgresWorkspaceAuthority, input: unknown) {
      await authority.assertWorkspace('manage')
      const { providerId, setupId, name } = bundledOAuthCreateSchema.parse(input)
      const bundled = bundledWorkspaceOAuth(providerId, setupId, managedGoogle)
      if (!bundled) {
        throw storageCapabilityUnavailable()
      }

      const { setup, oauth } = bundled
      const target = setup.target
      const remote = 'url' in target
      const settings = connectionSettingsSchema.parse({
        adapter: remote ? 'remote-mcp' : 'openapi',
        endpoint: remote ? target.url : target.baseUrl,
        protocolVersion: remote ? target.protocolVersion : '2025-11-25',
        ...(!remote && {
          securityScheme: target.securityScheme,
          securitySelections: target.securitySelections,
        }),
        name,
        providerName: bundled.name,
        network: 'public',
        allowPlaintextCredentials: false,
        credential: { type: 'oauth' },
      })
      const document = remote ? undefined : JSON.stringify(target.document)
      const binding = bundledOAuthBindingSchema.parse({
        issuer: oauth.issuer,
        appId: oauth.appId,
        resource:
          (remote ? mcpOAuthResource(settings.endpoint, oauth.resource) : oauth.resource) ?? '',
        setup: oauth,
      })
      const signal = AbortSignal.any([stopped.signal, AbortSignal.timeout(10_000)])
      if (document) {
        await prepareOpenapi(document, settings, 1, signal, postgresOAuthProfile(binding.setup))
      }

      return coordinator.run(() =>
        storage.transaction(async (db) => {
          await authority.assertWorkspace('manage')
          signal.throwIfAborted()
          const { saved } = await configure(db, authority, settings, undefined, {
            document,
            oauth: binding,
          })
          await db.insert(connection).values(saved)

          return summary(db, saved)
        }),
      )
    },
    async createBundledOpenapi(authority: PostgresWorkspaceAuthority, input: unknown) {
      await authority.assertWorkspace('manage')
      const parsed = bundledOpenapiCreateSchema.safeParse(input)
      if (!parsed.success) {
        throw inputInvalid()
      }

      const { providerId, setupId, name, secret, teamControl } = parsed.data
      const bundled = bundledWorkspaceOpenapi(providerId, setupId)
      if (!bundled) {
        throw storageCapabilityUnavailable()
      }

      const { target } = bundled.setup
      const settings = connectionSettingsSchema.parse({
        adapter: 'openapi',
        name,
        providerName: bundled.name,
        endpoint: target.baseUrl,
        securityScheme: target.securityScheme,
        securitySelections: target.securitySelections,
        network: 'public',
        allowPlaintextCredentials: false,
        protocolVersion: '2025-11-25',
        credential: { type: 'bearer', secret, ...(teamControl && { teamControl }) },
      })
      const document = JSON.stringify(target.document)
      const signal = AbortSignal.any([stopped.signal, AbortSignal.timeout(10_000)])
      const tools = await prepareOpenapi(document, settings, 1, signal)

      return coordinator.run(() =>
        storage.transaction(async (db) => {
          signal.throwIfAborted()
          await authority.assertWorkspace('manage')
          const { saved } = await configure(db, authority, settings, undefined, { document })
          await db.insert(connection).values(saved)
          await installObservation(db, saved.id, tools)

          return summary(db, saved)
        }),
      )
    },
    async edit(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = connectionEditSchema.safeParse(input)
      if (!parsed.success) {
        throw inputInvalid()
      }
      const { id, revision, ...settings } = parsed.data
      const oauth = await discoverOAuth(authority, settings, { id, revision })

      const edit = await coordinator.run(() => {
        return storage.transaction(async (db) => {
          const { existing, repair } = await editableConnection(db, authority, { id, revision })
          const restoring = repair?.state === 'test-required'
          const paused = await connectionPaused(db, existing)
          const { credential } = settings
          const replacementSecret =
            credential.type === 'bearer' || credential.type === 'header'
              ? credential.secret
              : undefined
          const replacingPausedCredential = paused && credential.type !== 'oauth'
          if (replacingPausedCredential && replacementSecret === undefined) {
            throw workspaceConnectionPaused()
          }

          const { saved, targetChanged } = await configure(db, authority, settings, existing, {
            oauth,
          })
          const credentialTargetChanged =
            saved.endpoint !== existing.endpoint ||
            saved.network !== existing.network ||
            saved.protocolVersion !== existing.protocolVersion ||
            saved.credentialType !== existing.credentialType ||
            saved.headerName !== existing.headerName
          if ((restoring || repair?.state === 'consent-required') && credentialTargetChanged) {
            throw restoreReviewRequired()
          }
          if (paused && replacementSecret !== undefined && saved.adapter === 'openapi') {
            // A restore probe validates the OpenAPI definition without checking the credential.
            throw new OperationError(
              'WORKSPACE_REPAIR_UNVERIFIABLE',
              'This OpenAPI setup has no supported credential check. The Connection remains unavailable.',
            )
          }
          if (paused && replacementSecret !== undefined && !restoring) {
            if (
              credentialTargetChanged ||
              saved.adapter !== existing.adapter ||
              saved.allowPlaintextCredentials !== existing.allowPlaintextCredentials ||
              saved.securityScheme !== existing.securityScheme ||
              canonical(saved.securitySelections) !== canonical(existing.securitySelections)
            ) {
              throw workspaceConnectionPaused()
            }
            return { existing, saved, targetChanged, secret: replacementSecret }
          }

          const result = await saveEdit(db, saved, targetChanged)

          return { result }
        })
      })
      if ('result' in edit) {
        return edit.result
      }

      const { signal, finish } = beginProbe()
      const check = async (db: NodePgDatabase) => {
        await authority.assertWorkspace('manage')
        const current = await connectionInWorkspace(db, authority.workspaceId, id)
        if (
          !sameConnectionBinding(current, edit.existing) ||
          current.credentialStatus !== edit.existing.credentialStatus
        ) {
          throw new OperationError(
            'CONNECTION_CHANGED',
            'The Connection credential changed. Refresh its settings and try again.',
          )
        }

        signal.throwIfAborted()
      }

      try {
        await discoverRemoteTools(
          connectionSettings(edit.saved),
          edit.secret,
          edit.saved.targetRevision,
          signal,
          () => signal.throwIfAborted(),
          undefined,
          (start) => {
            return dispatchUnderConsumerAuthority(
              coordinator,
              () => storage.transaction(check),
              start,
            )
          },
        )

        return await coordinator.run(() => {
          return storage.transaction(async (db) => {
            await check(db)

            return saveEdit(db, edit.saved, edit.targetChanged)
          })
        })
      } finally {
        finish()
      }
    },
    remove(authority: PostgresWorkspaceAuthority, id: string, revision: number) {
      return coordinator.run(() =>
        storage.transaction(async (db) => {
          await authority.assertWorkspace('manage')
          const saved = await connectionInWorkspace(db, authority.workspaceId, id)
          assertRevision(saved, revision)
          await db.delete(connection).where(eq(connection.id, id))

          return { removed: true as const, connectionId: id }
        }),
      )
    },
    async probe(authority: PostgresWorkspaceAuthority, id: string, enableGmailAttachments = false) {
      const { signal, finish } = beginProbe()
      try {
        const read = async () => {
          await authority.assertWorkspace('manage')
          return storage.run(async (db) => {
            const saved = await connectionInWorkspace(db, authority.workspaceId, id)
            const repair = await postgresConnectionRepair(db, id)
            if (
              repair &&
              repair.state !== 'repaired' &&
              (repair.state !== 'test-required' || enableGmailAttachments)
            ) {
              throw restoreReviewRequired()
            }
            await assertConnectionReady(db, saved)

            return saved
          })
        }
        const initial = await coordinator.run(read)
        const oauth =
          initial.credentialType === 'oauth'
            ? await oauthCredentials.acquire(read, signal)
            : undefined
        const saved = oauth?.saved ?? initial
        const settings = connectionSettings(saved)
        const secret =
          oauth?.secret ??
          (saved.encryptedCredential
            ? await secrets.decrypt(saved, saved.encryptedCredential)
            : null)
        const check = async () => {
          const current = await read()

          if (!sameConnectionBinding(current, saved)) {
            throw new OperationError(
              'CONNECTION_CHANGED',
              'The Connection changed. Refresh its settings and try again.',
            )
          }
          storage.ownershipLost.throwIfAborted()
          signal.throwIfAborted()
        }
        const [error, prepared] = await tryCatch(async () => {
          if (saved.adapter === 'openapi' && saved.openapiDocument !== null) {
            const tools = await prepareOpenapi(
              saved.openapiDocument,
              settings,
              saved.targetRevision,
              signal,
              oauth?.profile,
            )
            if (!enableGmailAttachments) {
              return { document: null, tools }
            }

            const document = gmailAttachmentUpdate(saved)
            if (!document) {
              throw new OperationError(
                'CONNECTION_CHANGED',
                'A Gmail attachment update is unavailable for this Connection.',
              )
            }

            const updatedTools = await prepareOpenapi(
              document,
              settings,
              saved.targetRevision,
              signal,
              oauth?.profile,
            )
            if (
              !updatedTools.some(
                ({ name, available }) => name === gmailAttachmentToolName && available,
              )
            ) {
              throw new OperationError(
                'OPENAPI_INVALID',
                'The Gmail attachment tool could not be prepared.',
              )
            }

            return { document, tools: updatedTools }
          }

          const tools = await discoverRemoteTools(
            settings,
            secret,
            saved.targetRevision,
            signal,
            () => signal.throwIfAborted(),
            undefined,
            (start) => dispatchUnderConsumerAuthority(coordinator, check, start),
            googleWorkspaceOAuth(saved)?.tools,
          )

          return { document: null, tools }
        })
        if (error) {
          if (isOperationError(error) && error.code === 'CONNECTION_REAUTH_REQUIRED') {
            await coordinator.run(() => storage.run((db) => rejectCredential(db, saved)))
          }
          throw error
        }

        return coordinator.run(async () => {
          await check()
          const { document, tools } = prepared
          const revision = saved.revision + (document ? 1 : 0)
          const observed = await storage.transaction(async (db) => {
            if (document) {
              await db
                .update(connection)
                .set({ openapiDocument: document, revision })
                .where(eq(connection.id, id))
            }

            const rows = await installObservation(db, id, tools)
            await setPostgresConnectionRepair(db, id, 'test-required', 'repaired')
            return rows
          })

          return {
            connectionId: id,
            revision,
            tools: observed.map(({ id, name, available, fingerprint, reason }) => ({
              id,
              name,
              available,
              fingerprint,
              reason,
            })),
          }
        })
      } finally {
        finish()
      }
    },
  }
}
