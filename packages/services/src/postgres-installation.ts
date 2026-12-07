import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { installationStatusSchema } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { eq, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { createBackupFence } from './backup-fence.js'
import { createConsumerCoordinator } from './consumer-coordinator.js'
import type { GitHubAuthenticationConfig } from './github-authentication.js'
import { keyVerifier, readInstallationKey, verifyInstallationKey } from './installation-key.js'
import { acquireInstallationLock } from './installation-lock.js'
import {
  incompleteState,
  newPublication,
  postgresPublication,
  readPublication,
  verifyPublicationIdentity,
  writePublication,
} from './installation-publication.js'
import { clientGrantCutoverMigrationId, incompatibleState } from './migrations.js'
import { createPostgresAuthentication } from './postgres-auth.js'
import { createPostgresBotGrants } from './postgres-bot-grants.js'
import { convertPostgresClientGrants } from './postgres-client-grant-cutover.js'
import { createPostgresConnections } from './postgres-connections.js'
import { createPostgresConsumerTools } from './postgres-consumer-tools.js'
import { openPostgresDatabase } from './postgres-database.js'
import { createPostgresMemberGrants } from './postgres-member-grants.js'
import {
  applyPostgresMigrations,
  createPostgresJournal,
  postgresMigrations,
  verifyPostgresMigrations,
} from './postgres-migrations.js'
import { createPostgresOperatorSetup } from './postgres-operator-setup.js'
import { collaborativeMode, installation } from './postgres-schema.js'
import { createPostgresUpstreamCredentials } from './postgres-upstream-credentials.js'
import { createPostgresUpstreamOAuth } from './postgres-upstream-oauth.js'
import { createPostgresUserClients } from './postgres-user-clients.js'
import { createPostgresWorkspaceBots } from './postgres-workspace-bots.js'
import { prepareStorage } from './storage.js'

export async function openPostgresInstallation(
  directory: string | undefined,
  connectionString: string,
  mode: 'initialize' | 'existing',
  environmentKey?: Buffer,
  role: 'serve' | 'maintenance' = 'maintenance',
  slackClientId?: string,
) {
  if (!environmentKey && !directory) {
    throw incompleteState()
  }
  const dataDir = !environmentKey && directory ? prepareStorage(directory) : undefined
  const release = dataDir ? await acquireInstallationLock(dataDir) : undefined
  const shared = !!environmentKey && role === 'serve'
  let storage: Awaited<ReturnType<typeof openPostgresDatabase>> | undefined
  let opened = false

  try {
    if (dataDir && existsSync(join(dataDir, 'patchbay.sqlite'))) {
      throw incompleteState()
    }

    const database = await openPostgresDatabase(connectionString, undefined, shared)
    storage = database
    const { key, status, publication } = await database.transaction(async (db) => {
      return initialize(db, dataDir, mode, environmentKey, shared)
    })

    // The remote transaction is durable before the local marker is published.
    if (dataDir && publication.phase === 'initializing') {
      writePublication(dataDir, key, { ...publication, phase: 'published' })
    }
    database.ownershipLost.throwIfAborted()
    const operatorSetup = createPostgresOperatorSetup(database, status.installationId)
    const work = createBackupFence()
    const coordinator = createConsumerCoordinator(
      work,
      () => database.ownershipLost.throwIfAborted(),
      shared ? database.coordinate : undefined,
    )
    const userClients = createPostgresUserClients(
      database,
      key,
      status.installationId,
      publication.authorityEpoch,
      coordinator,
      work,
    )
    const oauth = createPostgresUpstreamCredentials(
      database,
      coordinator,
      key,
      status.installationId,
    )
    const upstreamOAuth = createPostgresUpstreamOAuth(
      database,
      coordinator,
      oauth,
      key,
      status.installationId,
      slackClientId,
    )
    const bots = createPostgresWorkspaceBots(database, key, publication.authorityEpoch, coordinator)
    const tools = createPostgresConsumerTools(
      database,
      key,
      status.installationId,
      userClients,
      work,
      oauth,
      bots,
    )
    const connections = createPostgresConnections(
      database,
      key,
      status.installationId,
      coordinator,
      oauth,
      slackClientId,
    )
    const memberConnectionGrants = createPostgresMemberGrants(database, coordinator)
    opened = true

    return {
      operatorSetup,
      work,
      tools,
      connections,
      upstreamOAuth,
      memberConnectionGrants,
      bots,
      botConnectionGrants: createPostgresBotGrants(database, coordinator),
      userClients,
      ownershipLost: database.ownershipLost,
      authenticateCollaborative(config: GitHubAuthenticationConfig) {
        return createPostgresAuthentication(
          database,
          key,
          status.installationId,
          publication.authorityEpoch,
          operatorSetup,
          config,
          coordinator,
        )
      },
      async getStatus(signupsEnabled?: boolean) {
        if (signupsEnabled !== undefined) {
          return { ...status, mode: 'collaborative' as const, setup: 'not-applicable' as const }
        }

        const operator = await operatorSetup.currentOperator()

        return {
          ...status,
          mode: 'collaborative' as const,
          setup: operator ? ('complete' as const) : ('required' as const),
        }
      },
      async recordOrigin(origin: string) {
        await database.run((db) =>
          db
            .update(installation)
            .set({
              recoveryOrigin: shared
                ? sql`coalesce(${installation.recoveryOrigin}, ${origin})`
                : origin,
            })
            .where(eq(installation.singleton, 1)),
        )
      },
      async close() {
        try {
          await database.close()
        } finally {
          release?.()
        }
      },
    }
  } finally {
    if (!opened) {
      try {
        await storage?.close()
      } finally {
        release?.()
      }
    }
  }
}

async function initialize(
  db: NodePgDatabase,
  dataDir: string | undefined,
  mode: 'initialize' | 'existing',
  environmentKey: Buffer | undefined,
  shared: boolean,
) {
  const { rows } = await db.execute<{ installed: boolean; empty: boolean }>(sql`
    SELECT pg_catalog.to_regclass('public.installation') IS NOT NULL AS installed,
      NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_class AS relation
        JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        WHERE namespace.nspname IN ('public', 'drizzle')
      ) AS empty
  `)
  const state = rows[0]
  if (!state || (!state.installed && !state.empty)) {
    throw incompatibleState()
  }
  if (!state.installed && mode === 'existing') {
    throw new OperationError('INSTALLATION_MODE', 'Select an existing PostgreSQL installation.')
  }

  const [error, initialized] = await tryCatch(async () => {
    const migrations = postgresMigrations()
    const applied = state.installed ? await verifyPostgresMigrations(db, migrations) : 0
    const [saved] = state.installed
      ? await db
          .select({
            installationId: installation.installationId,
            createdAt: installation.createdAt,
            authorityEpoch: installation.authorityEpoch,
            keyVerifier: installation.keyVerifier,
          })
          .from(installation)
          .limit(1)
      : []
    const key =
      environmentKey ??
      (dataDir && (await readInstallationKey(dataDir, state.installed, 'postgresql')))
    if (!key) {
      throw incompleteState()
    }
    const publication = dataDir
      ? await readPublication(dataDir, key)
      : saved
        ? postgresPublication(saved)
        : newPublication('postgresql')
    if (
      publication?.storage !== 'postgresql' ||
      (!state.installed && publication.phase !== 'initializing')
    ) {
      throw incompleteState()
    }
    if (state.installed) {
      verifyInstallationKey(key, saved?.installationId ?? '', saved?.keyVerifier ?? null)
      verifyPublicationIdentity(publication, saved)
      const [collaborative] = await db.select().from(collaborativeMode)
      if (!collaborative || saved?.authorityEpoch !== publication.authorityEpoch) {
        throw incompatibleState()
      }
    } else {
      await createPostgresJournal(db, true)
    }

    if (shared && state.installed && applied < migrations.length) {
      const { rows } = await db.execute<{ exclusive: boolean }>(
        sql`SELECT pg_catalog.pg_try_advisory_xact_lock(1885434979, 1751277945) AS exclusive`,
      )
      if (!rows[0]?.exclusive) {
        throw new OperationError(
          'INSTALLATION_BUSY',
          'Stop other Patchbay processes before upgrading this database schema.',
        )
      }
    }
    const pending = migrations.slice(applied)
    await applyPostgresMigrations(db, pending)

    if (
      state.installed &&
      pending.some((migration) => migration.folderMillis === clientGrantCutoverMigrationId)
    ) {
      await convertPostgresClientGrants(db, publication.authorityEpoch)
    }

    if (!state.installed) {
      await db.insert(installation).values({
        installationId: publication.installationId,
        createdAt: publication.createdAt,
        keyVerifier: keyVerifier(key, publication.installationId),
        authorityEpoch: publication.authorityEpoch,
      })
      await db.insert(collaborativeMode).values({ singleton: 1 })
    }
    return { key, publication }
  })

  if (error) {
    throw error instanceof OperationError ? error : incompatibleState()
  }

  const { key, publication } = initialized
  const status = installationStatusSchema.parse({
    ready: true,
    setup: 'required',
    installationId: publication.installationId,
    createdAt: publication.createdAt,
  })

  return { key, status, publication }
}

export type PostgresInstallation = Awaited<ReturnType<typeof openPostgresInstallation>>
