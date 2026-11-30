import {
  connectionEditSchema,
  connectionIdSchema,
  connectionSettingsSchema,
  personalShortcutPrefix,
} from '@patchbay/contracts'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { and, eq, isNotNull, ne } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type { BackupFence } from './backup-fence.js'
import { connectionSecretStore } from './connection-secret.js'
import {
  configureConnection,
  connectionSettings,
  connectionSummary,
  inputInvalid,
} from './connection-settings.js'
import { connectionShortcutNameConflict, scopedShortcutName } from './connection-shortcut-name.js'
import type { createConsumerCoordinator } from './consumer-coordinator.js'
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
import { connection, workspace } from './postgres-schema.js'
import { discoverRemoteTools } from './remote-mcp.js'
import {
  staticCredentialProvenance,
  workspaceConnectionPaused,
} from './shared-connection-credentials.js'
import { storageCapabilityUnavailable } from './storage-configuration.js'
import { observedTool } from './tool-policy.js'
import { assertTargetResolvable } from './upstream-target.js'

type Saved = typeof connection.$inferSelect

export function createPostgresConnections(
  storage: PostgresDatabase,
  key: Buffer,
  installationId: string,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
  work: BackupFence,
) {
  const secrets = connectionSecretStore(key, installationId)
  const stopped = new AbortController()
  let activeProbes = 0

  async function summary(db: NodePgDatabase, saved: Saved) {
    return connectionSummary(saved, {
      catalog: null,
      paused: await connectionPaused(db, saved),
      restoreState: null,
    })
  }

  async function configure(
    db: NodePgDatabase,
    authority: PostgresWorkspaceAuthority,
    input: unknown,
    existing?: Saved,
  ) {
    if (existing) {
      assertSupportedConnection(existing)
      if (await connectionPaused(db, existing)) {
        throw workspaceConnectionPaused()
      }
    }

    const parsed = connectionSettingsSchema.safeParse(input)
    if (!parsed.success) {
      throw inputInvalid()
    }
    const { adapter, credential } = parsed.data
    if (adapter !== 'remote-mcp' || !['none', 'bearer', 'header'].includes(credential.type)) {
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
    const { saved, settings, targetChanged } = configureConnection(
      input,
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
        saved.workspaceCredentialProvenance = staticCredentialProvenance(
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

    return { saved, settings, targetChanged }
  }

  function assertRevision(saved: Saved, revision: number) {
    if (saved.revision !== revision) {
      throw new OperationError(
        'CONNECTION_CHANGED',
        'The Connection changed. Refresh its settings and try again.',
      )
    }
  }

  return {
    stop() {
      stopped.abort()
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

        return storage.run((db) => Promise.all(saved.map((item) => summary(db, item))))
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
          return {
            ...(await summary(db, saved)),
            botGrantsAvailable: false,
            tools: (await observedTools(db, id)).map(observedTool),
          }
        })
      })
    },
    create(authority: PostgresWorkspaceAuthority, input: unknown) {
      return coordinator.run(() =>
        storage.transaction(async (db) => {
          await authority.assertWorkspace('manage')
          const { saved } = await configure(db, authority, input)
          await db.insert(connection).values(saved)

          return summary(db, saved)
        }),
      )
    },
    edit(authority: PostgresWorkspaceAuthority, input: unknown) {
      const parsed = connectionEditSchema.safeParse(input)
      if (!parsed.success) {
        throw inputInvalid()
      }
      const { id, revision, ...settings } = parsed.data

      return work.run(async () => {
        const candidate = await coordinator.run(() =>
          storage.transaction(async (db) => {
            await authority.assertWorkspace('manage')
            const existing = await connectionInWorkspace(db, authority.workspaceId, id)
            assertRevision(existing, revision)
            return configure(db, authority, settings, existing)
          }),
        )
        await assertTargetResolvable(
          candidate.settings,
          AbortSignal.any([stopped.signal, AbortSignal.timeout(10_000)]),
        )

        return coordinator.run(() =>
          storage.transaction(async (db) => {
            await authority.assertWorkspace('manage')
            const existing = await connectionInWorkspace(db, authority.workspaceId, id)
            assertRevision(existing, revision)
            const { saved, targetChanged } = await configure(db, authority, settings, existing)
            await db.update(connection).set(saved).where(eq(connection.id, id))
            if (targetChanged) {
              await installObservation(db, id, [])
            }
            return summary(db, saved)
          }),
        )
      })
    },
    remove(authority: PostgresWorkspaceAuthority, id: string, revision: number) {
      return coordinator.run(() =>
        storage.transaction(async (db) => {
          await authority.assertWorkspace('manage')
          const saved = await connectionInWorkspace(db, authority.workspaceId, id)
          assertRevision(saved, revision)
          await db.delete(connection).where(eq(connection.id, id))

          return { removed: true as const }
        }),
      )
    },
    async probe(authority: PostgresWorkspaceAuthority, id: string) {
      if (stopped.signal.aborted || activeProbes >= 2) {
        throw new OperationError(
          'SERVER_BUSY',
          'Connection discovery is busy or stopping. Retry shortly.',
        )
      }
      activeProbes++
      try {
        const signal = AbortSignal.any([stopped.signal, AbortSignal.timeout(10_000)])
        const read = async () => {
          await authority.assertWorkspace('manage')
          return storage.run(async (db) => {
            const saved = await connectionInWorkspace(db, authority.workspaceId, id)
            await assertConnectionReady(db, saved)

            return saved
          })
        }
        const saved = await coordinator.run(read)
        const settings = connectionSettings(saved)
        const secret = saved.encryptedCredential
          ? await secrets.decrypt(saved, saved.encryptedCredential)
          : null
        const check = async () => {
          if (!sameConnectionBinding(await read(), saved)) {
            throw new OperationError(
              'CONNECTION_CHANGED',
              'The Connection changed. Refresh its settings and try again.',
            )
          }
          storage.ownershipLost.throwIfAborted()
          signal.throwIfAborted()
        }
        const [error, tools] = await tryCatch(() =>
          discoverRemoteTools(
            settings,
            secret,
            saved.targetRevision,
            signal,
            () => signal.throwIfAborted(),
            undefined,
            (start) =>
              coordinator
                .run(async () => {
                  await check()
                  return { response: start() }
                })
                .then(({ response }) => response),
          ),
        )
        if (error) {
          if (isOperationError(error) && error.code === 'CONNECTION_REAUTH_REQUIRED') {
            await coordinator.run(() => storage.run((db) => rejectCredential(db, saved)))
          }
          throw error
        }

        return coordinator.run(async () => {
          await check()
          const observed = await storage.transaction((db) => installObservation(db, id, tools))

          return {
            connectionId: id,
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
        activeProbes--
      }
    },
  }
}
