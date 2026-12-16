import { installationStatusSchema } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { eq, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { createBackupFence } from './backup-fence.js'
import { createConsumerCoordinator } from './consumer-coordinator.js'
import type { GitHubAuthenticationConfig } from './github-authentication.js'
import { keyVerifier, verifyInstallationKey } from './installation-key.js'
import {
  newPublication,
  postgresPublication,
  verifyPublicationIdentity,
} from './installation-publication.js'
import { createPostgresAuthentication } from './postgres-auth.js'
import { convertPostgresClientGrants } from './postgres-client-grant-cutover.js'
import { createPostgresConnections } from './postgres-connections.js'
import { createPostgresConsumerTools } from './postgres-consumer-tools.js'
import { openPostgresDatabase } from './postgres-database.js'
import { createPostgresMemberGrants } from './postgres-member-grants.js'
import {
  applyPostgresMigrations,
  createPostgresJournal,
  incompatibleState,
  postgresMigrations,
  verifyPostgresMigrations,
} from './postgres-migrations.js'
import { createPostgresOperatorSetup } from './postgres-operator-setup.js'
import { collaborativeMode, installation } from './postgres-schema.js'
import { createPostgresSkills } from './postgres-skills.js'
import { createPostgresUpstreamCredentials } from './postgres-upstream-credentials.js'
import { createPostgresUpstreamOAuth } from './postgres-upstream-oauth.js'
import { createPostgresUserClients } from './postgres-user-clients.js'
import type { GoogleOAuthClient } from './server-configuration.js'

export async function openPostgresInstallation(
  connectionString: string,
  key: Buffer,
  mode: 'initialize' | 'existing',
  role: 'serve' | 'maintenance' = 'maintenance',
  slackClientId?: string,
  googleOAuthClient?: GoogleOAuthClient,
) {
  const shared = role === 'serve'
  let storage: Awaited<ReturnType<typeof openPostgresDatabase>> | undefined
  let opened = false

  try {
    const database = await openPostgresDatabase(connectionString, undefined, shared)
    storage = database
    const { status, publication } = await database.transaction(async (db) => {
      return initialize(db, key, mode, shared)
    })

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
      googleOAuthClient,
    )
    const upstreamOAuth = createPostgresUpstreamOAuth(
      database,
      coordinator,
      oauth,
      key,
      status.installationId,
      slackClientId,
      googleOAuthClient,
    )
    const tools = createPostgresConsumerTools(
      database,
      key,
      status.installationId,
      userClients,
      work,
      oauth,
    )
    const connections = createPostgresConnections(
      database,
      key,
      status.installationId,
      coordinator,
      oauth,
      slackClientId,
      googleOAuthClient?.providers,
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
      userClients,
      skills: createPostgresSkills(database),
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
      close: database.close,
    }
  } finally {
    if (!opened) {
      await storage?.close()
    }
  }
}

async function initialize(
  db: NodePgDatabase,
  key: Buffer,
  mode: 'initialize' | 'existing',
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
    const publication = saved ? postgresPublication(saved) : newPublication()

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
    await applyPostgresMigrations(
      db,
      migrations.slice(applied),
      state.installed
        ? (tx) => convertPostgresClientGrants(tx, publication.authorityEpoch)
        : undefined,
    )

    if (!state.installed) {
      await db.insert(installation).values({
        installationId: publication.installationId,
        createdAt: publication.createdAt,
        keyVerifier: keyVerifier(key, publication.installationId),
        authorityEpoch: publication.authorityEpoch,
      })
      await db.insert(collaborativeMode).values({ singleton: 1 })
    }
    return publication
  })

  if (error) {
    throw error instanceof OperationError ? error : incompatibleState()
  }

  const publication = initialized
  const status = installationStatusSchema.parse({
    ready: true,
    setup: 'required',
    installationId: publication.installationId,
    createdAt: publication.createdAt,
  })

  return { status, publication }
}

export type PostgresInstallation = Awaited<ReturnType<typeof openPostgresInstallation>>
