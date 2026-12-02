import {
  connectionEditSchema,
  connectionIdSchema,
  connectionSettingsSchema,
  personalShortcutPrefix,
  restoreWorkspaceConnectionReviewSchema,
} from '@patchbay/contracts'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { and, eq, isNotNull, ne } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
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
import { discoverRemoteTools } from './remote-mcp.js'
import { restoreReviewRequired, workspaceConnectionReviewBinding } from './restore-repairs.js'
import {
  bindWorkspaceCredentialProvenance,
  workspaceConnectionPaused,
} from './shared-connection-credentials.js'
import { storageCapabilityUnavailable } from './storage-configuration.js'
import { observedTool } from './tool-policy.js'

type Saved = typeof connection.$inferSelect

export function createPostgresConnections(
  storage: PostgresDatabase,
  key: Buffer,
  installationId: string,
  coordinator: ReturnType<typeof createConsumerCoordinator>,
) {
  const secrets = connectionSecretStore(key, installationId)
  const stopped = new AbortController()
  let activeProbes = 0

  async function summary(db: NodePgDatabase, saved: Saved) {
    const paused = await connectionPaused(db, saved)
    const repair = await postgresConnectionRepair(db, saved.id)

    return connectionSummary(saved, { catalog: null, paused, restoreState: repair?.state ?? null })
  }

  async function configure(
    db: NodePgDatabase,
    authority: PostgresWorkspaceAuthority,
    input: unknown,
    existing?: Saved,
    restoringCredential = false,
  ) {
    if (existing) {
      assertSupportedConnection(existing)
    }

    const parsed = connectionSettingsSchema.safeParse(input)
    if (!parsed.success) {
      throw inputInvalid()
    }
    const { adapter, credential } = parsed.data
    if (adapter !== 'remote-mcp' || !['none', 'bearer', 'header'].includes(credential.type)) {
      throw storageCapabilityUnavailable()
    }
    const paused = existing && (await connectionPaused(db, existing))
    const replacingCredential =
      (credential.type === 'bearer' || credential.type === 'header') &&
      credential.secret !== undefined
    if (paused && !(restoringCredential && replacingCredential)) {
      throw workspaceConnectionPaused()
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

    const shared = await requireWorkspaceAccess(
      storage,
      authority.workspaceId,
      authority.userId,
      'manage',
    )
    const binding = workspaceConnectionReviewBinding(
      repair,
      saved,
      report.exportTime,
      shared === null,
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
      ]),
    )

    return { ...binding, bindingDigest }
  }

  return {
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
            'test-required',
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

          return { ...details, botGrantsAvailable: false, tools: tools.map(observedTool) }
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

      return coordinator.run(() => {
        return storage.transaction(async (db) => {
          await authority.assertWorkspace('manage')
          const existing = await connectionInWorkspace(db, authority.workspaceId, id)
          assertRevision(existing, revision)
          const repair = await postgresConnectionRepair(db, id)
          if (repair?.state === 'review-required') {
            throw restoreReviewRequired()
          }
          const { saved, targetChanged } = await configure(
            db,
            authority,
            settings,
            existing,
            repair?.state === 'test-required',
          )
          if (
            repair?.state === 'test-required' &&
            (saved.endpoint !== existing.endpoint ||
              saved.network !== existing.network ||
              saved.protocolVersion !== existing.protocolVersion ||
              saved.credentialType !== existing.credentialType ||
              saved.headerName !== existing.headerName)
          ) {
            throw restoreReviewRequired()
          }
          await db.update(connection).set(saved).where(eq(connection.id, id))
          if (targetChanged) {
            await installObservation(db, id, [])
          }

          return summary(db, saved)
        })
      })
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
            const repair = await postgresConnectionRepair(db, id)
            if (repair && !['test-required', 'repaired'].includes(repair.state)) {
              throw restoreReviewRequired()
            }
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
        const [error, tools] = await tryCatch(() =>
          discoverRemoteTools(
            settings,
            secret,
            saved.targetRevision,
            signal,
            () => signal.throwIfAborted(),
            undefined,
            (start) => dispatchUnderConsumerAuthority(coordinator, check, start),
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
          const observed = await storage.transaction(async (db) => {
            const rows = await installObservation(db, id, tools)
            await setPostgresConnectionRepair(db, id, 'test-required', 'repaired')
            return rows
          })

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
