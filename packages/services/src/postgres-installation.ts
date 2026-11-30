import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { installationStatusSchema } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { eq, sql } from 'drizzle-orm'
import { type MigrationMeta, readMigrationFiles } from 'drizzle-orm/migrator'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { createBackupFence } from './backup-fence.js'
import { createConsumerCoordinator } from './consumer-coordinator.js'
import { keyVerifier, readInstallationKey, verifyInstallationKey } from './installation-key.js'
import { acquireInstallationLock } from './installation-lock.js'
import {
  incompleteState,
  readPublication,
  verifyPublicationIdentity,
  writePublication,
} from './installation-publication.js'
import { incompatibleState } from './migrations.js'
import { createPostgresAuthentication } from './postgres-auth.js'
import { createPostgresConnections } from './postgres-connections.js'
import { createPostgresConsumerTools } from './postgres-consumer-tools.js'
import { openPostgresDatabase } from './postgres-database.js'
import { createPostgresMemberGrants } from './postgres-member-grants.js'
import { createPostgresOperatorSetup } from './postgres-operator-setup.js'
import { collaborativeMode, installation } from './postgres-schema.js'
import { createPostgresUserClients } from './postgres-user-clients.js'
import { prepareStorage } from './storage.js'

const migrationsFolder = fileURLToPath(new URL('../drizzle-postgres', import.meta.url))

export async function openPostgresInstallation(
  directory: string,
  connectionString: string,
  mode: 'initialize' | 'existing',
) {
  const dataDir = prepareStorage(directory)
  const release = await acquireInstallationLock(dataDir)
  let storage: Awaited<ReturnType<typeof openPostgresDatabase>> | undefined
  let opened = false

  try {
    if (existsSync(join(dataDir, 'patchbay.sqlite'))) {
      throw incompleteState()
    }

    const database = await openPostgresDatabase(connectionString)
    storage = database
    const { key, status, publication } = await database.transaction(async (db) => {
      return initialize(db, dataDir, mode)
    })

    // The remote transaction is durable before the local marker is published.
    if (publication.phase === 'initializing') {
      writePublication(dataDir, key, { ...publication, phase: 'published' })
    }
    database.ownershipLost.throwIfAborted()
    const operatorSetup = createPostgresOperatorSetup(database, status.installationId)
    const work = createBackupFence()
    const coordinator = createConsumerCoordinator(work, () =>
      database.ownershipLost.throwIfAborted(),
    )
    const userClients = createPostgresUserClients(
      database,
      key,
      status.installationId,
      publication.authorityEpoch,
      coordinator,
      work,
    )
    const tools = createPostgresConsumerTools(
      database,
      key,
      status.installationId,
      userClients,
      work,
    )
    const connections = createPostgresConnections(
      database,
      key,
      status.installationId,
      coordinator,
      work,
    )
    const memberConnectionGrants = createPostgresMemberGrants(database, coordinator)
    opened = true

    return {
      operatorSetup,
      work,
      tools,
      connections,
      memberConnectionGrants,
      userClients,
      ownershipLost: database.ownershipLost,
      authenticateCollaborative(config: {
        origin: string
        clientId: string
        clientSecret: string
      }) {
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
      async getStatus() {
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
            .set({ recoveryOrigin: origin })
            .where(eq(installation.singleton, 1)),
        )
      },
      async close() {
        try {
          await database.close()
        } finally {
          release()
        }
      },
    }
  } finally {
    if (!opened) {
      try {
        await storage?.close()
      } finally {
        release()
      }
    }
  }
}

async function initialize(db: NodePgDatabase, dataDir: string, mode: 'initialize' | 'existing') {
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

  const key = await readInstallationKey(dataDir, state.installed, 'postgresql')
  const publication = await readPublication(dataDir, key)
  if (
    publication?.storage !== 'postgresql' ||
    (!state.installed && publication.phase !== 'initializing')
  ) {
    throw incompleteState()
  }

  const [error] = await tryCatch(async () => {
    const migrations = readMigrationFiles({ migrationsFolder })
    let applied = 0
    if (state.installed) {
      applied = await verifyPostgresMigrations(db, migrations)
      const [saved] = await db.select().from(installation)
      verifyInstallationKey(key, saved?.installationId ?? '', saved?.keyVerifier ?? null)
      verifyPublicationIdentity(publication, saved)
      const [collaborative] = await db.select().from(collaborativeMode)
      if (!collaborative || saved?.authorityEpoch !== publication.authorityEpoch) {
        throw incompatibleState()
      }
    } else {
      await db.execute(sql`CREATE SCHEMA IF NOT EXISTS drizzle`)
      await db.execute(sql`
        CREATE TABLE drizzle.__drizzle_migrations (
          id serial PRIMARY KEY,
          hash text NOT NULL,
          created_at bigint NOT NULL
        )
      `)
    }

    // The driver migrator opens its own transaction on the session. Execute the
    // journal here so DDL, history, and the initial installation commit together.
    for (const migration of migrations.slice(applied)) {
      for (const statement of migration.sql) {
        await db.execute(sql.raw(statement))
      }
      await db.execute(sql`
        INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
        VALUES (${migration.hash}, ${migration.folderMillis})
      `)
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
  })

  if (error) {
    throw error instanceof OperationError ? error : incompatibleState()
  }

  const status = installationStatusSchema.parse({
    ready: true,
    setup: 'required',
    installationId: publication.installationId,
    createdAt: publication.createdAt,
  })

  return { key, status, publication }
}

async function verifyPostgresMigrations(db: NodePgDatabase, supported: readonly MigrationMeta[]) {
  const { rows } = await db.execute<{ hash: string; created_at: string }>(
    sql`SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at`,
  )

  if (
    rows.length === 0 ||
    rows.some((row, index) => {
      const migration = supported[index]

      return (
        !migration ||
        row.hash !== migration.hash ||
        row.created_at !== String(migration.folderMillis)
      )
    })
  ) {
    throw incompatibleState()
  }

  return rows.length
}

export type PostgresInstallation = Awaited<ReturnType<typeof openPostgresInstallation>>
