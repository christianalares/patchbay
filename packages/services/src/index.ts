import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, openSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { installationStatusSchema } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import Database from 'better-sqlite3'
import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { createAccessGroupService } from './access-groups.js'
import { createActivityService } from './activity.js'
import { backupOrigin, createBackupService } from './backup.js'
import { createBackupFence } from './backup-fence.js'
import { createBotConnectionGrants } from './bot-connection-grants.js'
import { createCatalogService } from './catalog.js'
import { createCollaborativeAuthentication } from './collaborative-auth.js'
import { createCollaborativeAuthDatabase } from './collaborative-auth-database.js'
import { collaborativeMode } from './collaborative-schema.js'
import { createConnectionService } from './connections.js'
import { createConsumerService } from './consumer.js'
import { createConsumerToolService } from './consumer-tools.js'
import type { GitHubAuthenticationConfig } from './github-authentication.js'
import { discardUnpublishedDatabase, publishInitializedFile } from './initialization.js'
import { keyVerifier, readInstallationKey, verifyInstallationKey } from './installation-key.js'
import { acquireInstallationLock } from './installation-lock.js'
import {
  incompleteState,
  readPublication,
  verifyPublicationIdentity,
  writePublication,
} from './installation-publication.js'
import { createManagementService } from './management.js'
import { createMemberConnectionGrants } from './member-connection-grants.js'
import { incompatibleState, migrateInstallation, verifyMigrationHistory } from './migrations.js'
import { createOperatorSetup } from './operator-setup.js'
import { createOwnerService } from './owner.js'
import { createOwnerAuthentication } from './owner-auth.js'
import { createRestoreRepairService } from './restore-repairs.js'
import { installation, owner } from './schema.js'
import { createSlackCliService } from './slack-cli-sessions.js'
import { createSlackLoginService } from './slack-login.js'
import { convertSqliteClientGrants } from './sqlite-client-grant-cutover.js'
import { prepareStorage } from './storage.js'
import { createToolPolicyService } from './tool-policies.js'
import { createUpstreamOAuthService } from './upstream-oauth.js'
import { createUserClientAuthorizations } from './user-client-authorizations.js'
import { createWorkspaceBots } from './workspace-bots.js'

export { builtInConnectionTools } from './built-in-connection-tools.js'
export { botTokenPrefix } from './workspace-bots.js'

export async function openInstallation(
  directory: string,
  options: {
    collaborative?: 'initialize' | 'existing'
    upstreamOAuthDevelopment?: boolean
    catalogDevelopment?: boolean
    slackCliWorkspaceFile?: string
    publicBotId?: string
  } = {},
) {
  const dataDir = prepareStorage(directory)
  const releaseLock = await acquireInstallationLock(dataDir)
  let sqlite: Database.Database | undefined
  let opened = false

  try {
    const databasePath = join(dataDir, 'patchbay.sqlite')
    const existing = existsSync(databasePath)

    if (options.collaborative === 'existing' && !existing) {
      throw new OperationError(
        'INSTALLATION_MODE',
        'Select an existing collaborative installation data directory.',
      )
    }

    const key = await readInstallationKey(dataDir)
    let publication = existing ? null : await readPublication(dataDir, key)

    if (!existing && (publication?.phase !== 'initializing' || publication.storage)) {
      throw incompleteState()
    }

    const startupPath = existing ? databasePath : discardUnpublishedDatabase(dataDir)

    if (!existing) {
      closeSync(openSync(startupPath, 'ax', 0o600))
    }

    sqlite = new Database(startupPath)
    const db = drizzle(sqlite)
    const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url))
    if (existing) {
      const [error] = await tryCatch(async () => {
        verifyMigrationHistory(db, migrationsFolder)
        const saved = db
          .select({
            installationId: installation.installationId,
            createdAt: installation.createdAt,
            keyVerifier: installation.keyVerifier,
          })
          .from(installation)
          .get()
        verifyInstallationKey(key, saved?.installationId ?? '', saved?.keyVerifier ?? null)
        publication = await readPublication(dataDir, key)
        if (publication?.storage) {
          throw incompleteState()
        }
        verifyPublicationIdentity(publication, saved)
      })

      if (error) {
        throw error instanceof OperationError ? error : incompatibleState()
      }

      if (options.collaborative) {
        const modeTable = db.get(
          sql`SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'collaborative_mode'`,
        )

        if (!modeTable || !db.select().from(collaborativeMode).get()) {
          throw new OperationError(
            'INSTALLATION_MODE',
            'This data directory belongs to an Owner installation. Choose a fresh data directory for collaborative setup.',
          )
        }
      }
    }

    configureDurability(sqlite)
    await migrateInstallation(
      db,
      migrationsFolder,
      existing ? convertSqliteClientGrants : undefined,
    )

    if (!existing) {
      if (!publication) {
        throw incompleteState()
      }

      const { installationId, createdAt } = publication
      db.insert(installation)
        .values({
          installationId,
          createdAt,
          keyVerifier: keyVerifier(key, installationId),
        })
        .run()
      if (options.collaborative === 'initialize') {
        db.insert(collaborativeMode).values({ singleton: 1 }).run()
      }
    }

    const saved = db.select().from(installation).get()
    const status = installationStatusSchema.parse({
      ready: true,
      setup: 'required',
      installationId: saved?.installationId,
      createdAt: saved?.createdAt,
    })

    verifyPublicationIdentity(publication, status)

    if (!existing) {
      sqlite.pragma('wal_checkpoint(TRUNCATE)')
      sqlite.close()
      publishInitializedFile(startupPath, databasePath)
      sqlite = new Database(databasePath)
      configureDurability(sqlite)
    }

    if (publication?.phase !== 'published') {
      writePublication(dataDir, key, {
        phase: 'published',
        installationId: status.installationId,
        createdAt: status.createdAt,
      })
    }

    const database = sqlite
    const durableDb = drizzle(database)
    const isCollaborative = !!durableDb.select().from(collaborativeMode).get()
    const savedEpoch = durableDb.select().from(installation).get()?.authorityEpoch
    const authorityEpoch = savedEpoch ?? randomBytes(32).toString('hex')
    if (savedEpoch === null) {
      durableDb
        .update(installation)
        .set({ authorityEpoch })
        .where(eq(installation.singleton, 1))
        .run()
    } else if (!savedEpoch || !/^[a-f0-9]{64}$/.test(savedEpoch)) {
      throw incompatibleState()
    }
    const work = createBackupFence()
    const ownerService = createOwnerService(durableDb, status.installationId, work)
    const operatorSetup = isCollaborative
      ? createOperatorSetup(durableDb, status.installationId, ownerService.reserveAttempt)
      : null
    const collaborativeDatabase = isCollaborative
      ? createCollaborativeAuthDatabase(durableDb)
      : null
    const backup = createBackupService(database, dataDir, {
      pause: work.pause,
      owner: ownerService,
    })
    work.onCancelCapture(backup.cancel)
    const consumer = createConsumerService(
      durableDb,
      key,
      status.installationId,
      ownerService,
      work,
      collaborativeDatabase?.assertOutsideOtherTransaction,
    )
    const userClients = collaborativeDatabase
      ? createUserClientAuthorizations(
          durableDb,
          key,
          status.installationId,
          authorityEpoch,
          consumer,
          work,
          collaborativeDatabase,
        )
      : null
    const bots = collaborativeDatabase
      ? createWorkspaceBots(
          durableDb,
          key,
          authorityEpoch,
          consumer.coordinator,
          collaborativeDatabase.assertOutsideOtherTransaction,
          options.publicBotId,
        )
      : null
    const upstreamOAuth = createUpstreamOAuthService(
      durableDb,
      key,
      status.installationId,
      consumer.coordinator,
      options.upstreamOAuthDevelopment ?? false,
      work,
    )
    const connections = createConnectionService(
      durableDb,
      key,
      status.installationId,
      consumer.coordinator,
      upstreamOAuth,
      work,
      options.catalogDevelopment ?? false,
    )
    const catalog = createCatalogService(
      durableDb,
      options.catalogDevelopment ?? false,
      key,
      status.installationId,
      connections,
      upstreamOAuth,
      work,
      ownerService,
    )
    await catalog.initialize()
    const slackLogin = createSlackLoginService(
      connections,
      work,
      options.catalogDevelopment ?? false,
    )
    const installationServices = {
      slackLogin,
      operatorSetup,
      authenticateCollaborative(config: GitHubAuthenticationConfig) {
        if (!operatorSetup || !collaborativeDatabase) {
          throw new OperationError(
            'INSTALLATION_MODE',
            'Select collaborative mode with local operator setup.',
          )
        }

        return createCollaborativeAuthentication(
          durableDb,
          key,
          status.installationId,
          authorityEpoch,
          operatorSetup,
          collaborativeDatabase,
          consumer.coordinator,
          config,
        )
      },
      work,
      backup,
      restore: createRestoreRepairService(durableDb, ownerService, work, consumer.coordinator),
      recordOrigin(origin: string) {
        durableDb
          .update(installation)
          .set({ recoveryOrigin: backupOrigin(origin) })
          .where(eq(installation.singleton, 1))
          .run()
      },
      catalog,
      upstreamOAuth,
      owner: ownerService,
      activity: createActivityService(durableDb, key, status.installationId, work),
      accessGroups: createAccessGroupService(
        durableDb,
        { initialize: consumer.initialize, revokeGroup: consumer.revokeGroup },
        consumer.coordinator,
      ),
      consumer,
      userClients,
      bots,
      memberConnectionGrants: createMemberConnectionGrants(durableDb, consumer.coordinator),
      botConnectionGrants: createBotConnectionGrants(durableDb, consumer.coordinator),
      toolPolicies: createToolPolicyService(durableDb, consumer.coordinator),
      tools: createConsumerToolService(
        durableDb,
        key,
        status.installationId,
        consumer,
        userClients,
        bots,
        upstreamOAuth,
        work,
        options.catalogDevelopment ?? false,
      ),
      management: createManagementService(durableDb, status.installationId, ownerService, work),
      connections,
      slackCli: createSlackCliService(
        connections,
        options.slackCliWorkspaceFile ?? join(homedir(), '.config', 'slackcli', 'workspaces.json'),
        options.catalogDevelopment ?? false,
      ),
      authenticateOwner(origin: string) {
        if (operatorSetup) {
          throw new OperationError('UNAUTHORIZED', 'Owner access belongs to an Owner installation.')
        }

        return createOwnerAuthentication(
          durableDb,
          key,
          status.installationId,
          origin,
          ownerService,
          work,
        )
      },
      getStatus(signupsEnabled?: boolean) {
        if (signupsEnabled !== undefined) {
          return { ...status, mode: 'collaborative' as const, setup: 'not-applicable' as const }
        }

        if (operatorSetup) {
          return {
            ...status,
            mode: 'collaborative' as const,
            setup: operatorSetup.currentOperator() ? ('complete' as const) : ('required' as const),
          }
        }

        return {
          ...status,
          setup: durableDb.select().from(owner).get()
            ? ('complete' as const)
            : ('required' as const),
        }
      },
      async close() {
        slackLogin.stop()
        backup.stop()
        work.stop()
        await backup.cancel()
        database.close()
        releaseLock()
      },
    }
    opened = true

    return installationServices
  } finally {
    if (!opened) {
      sqlite?.close()
      releaseLock()
    }
  }
}

export type Installation = Awaited<ReturnType<typeof openInstallation>>

function configureDurability(database: Database.Database) {
  database.pragma('journal_mode = WAL')
  database.pragma('foreign_keys = ON')
  database.pragma('busy_timeout = 5000')
  database.pragma('synchronous = FULL')
}

export {
  backupSecretBytes,
  exportStoppedInstallation,
  maxBackupBytes,
} from './backup.js'
export { bundledWorkspaceApps } from './catalog-seed.js'
export { catalogClientLogo, clientLogoNames } from './client-logo-catalog.js'
export type { CollaborativeAuthentication } from './collaborative-auth.js'
export type { ConnectionAuthority } from './connection-authority.js'
export {
  postgresGoogleOAuthCallbackPath,
  postgresSlackOAuthCallbackPath,
} from './oauth-guidance.js'
export { invalidCredentials, OwnerFailure } from './owner.js'
export type { OwnerAuthentication } from './owner-auth.js'
export type { PostgresAuthentication } from './postgres-auth.js'
export { exportStoppedPostgres } from './postgres-backup.js'
export { openPostgresInstallation, type PostgresInstallation } from './postgres-installation.js'
export { reviewStoppedPostgresWorkspace } from './postgres-workspace-review.js'
export { restoreInstallation } from './restore.js'
export {
  allowsCollaborativeOrigin,
  defaultServerPort,
  readServerConfiguration,
  readSlackClientId,
} from './server-configuration.js'
export { readSlackCliSessions } from './slack-cli-sessions.js'
export { reviewStoppedWorkspace } from './stopped-workspace-review.js'
export {
  readStorageConfiguration,
  requireSqliteStorage,
  type StorageConfiguration,
  storageCapabilityUnavailable,
} from './storage-configuration.js'
