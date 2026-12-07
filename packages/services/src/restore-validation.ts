import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ownerPasswordSchema, publicOAuthSetup, restoreReportSchema } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { hashPassword, verifyPassword } from 'better-auth/crypto'
import Database from 'better-sqlite3'
import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { type MigrationMeta, readMigrationFiles } from 'drizzle-orm/migrator'
import { z } from 'zod'
import { createBackupFence } from './backup-fence.js'
import { pinnedKeys } from './catalog-validation.js'
import { createConsumerService } from './consumer.js'
import { verifyInstallationKey } from './installation-key.js'
import { readPublication } from './installation-publication.js'
import { hasLegacySqliteBots, validateLegacySqliteBots } from './legacy-sqlite-bots.js'
import { migrateInstallation, sqliteMigrationJournal } from './migrations.js'
import { upstreamOAuthCallback } from './oauth-guidance.js'
import { createOwnerService } from './owner.js'
import {
  collaborativeResetTables,
  validateArchivedWorkspacePolicies,
} from './restore-collaborative.js'
import { restoreOAuthValue, validateRestoreCredentials } from './restore-credentials.js'
import { boundRestoreRows, validateRestoreDomain } from './restore-domain.js'
import {
  assertRestoreVersion,
  restoreFailure,
  restoreJson,
  restoreManifestSchema,
  serializeRestoreReport,
  unsupportedSqliteCutover,
} from './restore-format.js'
import { restoreReport } from './restore-repairs.js'
import { archiveWorkspaceConnectionEvidence } from './restore-workspace-evidence.js'
import { archivedWorkspacePolicies } from './restore-workspace-policy.js'
import {
  accessGroup,
  accessGroupGrant,
  account,
  catalogState,
  collaborativeMode,
  connection,
  connectionCatalog,
  connectionTool,
  installation,
  owner,
  restoreHistory,
  restoreState,
  toolPolicy,
  upstreamOAuthSetup,
  workspace,
} from './schema.js'
import { allowsCollaborativeOrigin } from './server-configuration.js'
import { sqliteCutoverMigrationCount, writeSqliteCutoverSnapshot } from './sqlite-cutover.js'
import { preparedSetupSchema } from './upstream-oauth-profile.js'

const folder = fileURLToPath(new URL('../drizzle', import.meta.url))
const messageSchema = z.strictObject({
  stage: z.string(),
  manifest: restoreManifestSchema,
  origin: z.string(),
  password: z.string().optional(),
  fromSqlite: z.boolean(),
})

function schemaObjects(database: Database.Database) {
  const count = database.prepare('SELECT count(*) AS count FROM sqlite_schema').get() as {
    count: number
  }

  if (count.count > 128) {
    throw restoreFailure('BACKUP_INCOMPATIBLE')
  }

  return database
    .prepare('SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name')
    .all()
}
function validateSchema(database: Database.Database, migrations: MigrationMeta[], head: number) {
  // Keep supported release histories explicit alongside the current profile.
  const retainedHeads = [
    21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43,
  ]

  if (head !== migrations.length && !retainedHeads.includes(head)) {
    throw restoreFailure('BACKUP_INCOMPATIBLE')
  }

  const expected = new Database(':memory:')
  try {
    expected.exec(sqliteMigrationJournal)
    for (const migration of migrations.slice(0, head)) {
      for (const sql of migration.sql) {
        expected.exec(sql)
      }
    }

    if (JSON.stringify(schemaObjects(database)) !== JSON.stringify(schemaObjects(expected))) {
      throw restoreFailure('BACKUP_INCOMPATIBLE')
    }
  } finally {
    expected.close()
  }
}
function validateRows(database: Database.Database) {
  let count = 0
  let total = 0
  const tables = database
    .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
    .all() as { name: string }[]
  for (const { name } of tables) {
    for (const row of database.prepare(`SELECT * FROM "${name}"`).iterate()) {
      count += 1

      if (count > 250_000) {
        throw restoreFailure()
      }

      for (const value of Object.values(row as Record<string, unknown>)) {
        if (typeof value === 'number' && !Number.isSafeInteger(value)) {
          throw restoreFailure()
        }

        if (typeof value === 'string') {
          const size = Buffer.byteLength(value)
          total += size

          if (
            size > 20 * 1024 * 1024 ||
            total > 256 * 1024 * 1024 ||
            Buffer.from(value).toString('utf8') !== value
          ) {
            throw restoreFailure()
          }
        } else if (value !== null && typeof value !== 'number') {
          throw restoreFailure()
        }
      }
    }
  }
  const foreignKeys = database.pragma('foreign_key_check')

  if (
    database.pragma('integrity_check', { simple: true }) !== 'ok' ||
    !Array.isArray(foreignKeys) ||
    foreignKeys.length !== 0
  ) {
    throw restoreFailure()
  }
}

async function validate(input: unknown) {
  const { stage, manifest, origin, password, fromSqlite } = messageSchema.parse(input)
  const database = new Database(join(stage, 'patchbay.sqlite'), {
    fileMustExist: true,
  })
  try {
    database.pragma('trusted_schema = OFF')
    database.pragma('hard_heap_limit = 134217728')
    database.pragma('temp_store = FILE')
    database.pragma('foreign_keys = ON')
    database.pragma('synchronous = FULL')
    database.pragma('busy_timeout = 1000')

    if (
      database.pragma('trusted_schema', { simple: true }) !== 0 ||
      database.pragma('hard_heap_limit', { simple: true }) !== 134217728
    ) {
      throw restoreFailure()
    }

    const migrations = readMigrationFiles({ migrationsFolder: folder })
    if (fromSqlite && manifest.migrations.length !== sqliteCutoverMigrationCount) {
      throw unsupportedSqliteCutover()
    }

    validateSchema(database, migrations, manifest.migrations.length)
    const applied = database
      .prepare('SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at')
      .all() as { hash: string; created_at: number }[]
    const expectedHistory = migrations.slice(0, manifest.migrations.length).map((entry) => {
      return { id: entry.folderMillis, checksum: entry.hash }
    })

    if (
      JSON.stringify(expectedHistory) !== JSON.stringify(manifest.migrations) ||
      JSON.stringify(
        applied.map((entry) => {
          return { id: entry.created_at, checksum: entry.hash }
        }),
      ) !== JSON.stringify(expectedHistory)
    ) {
      throw restoreFailure('BACKUP_INCOMPATIBLE')
    }

    boundRestoreRows(database)
    validateRows(database)
    const db = drizzle(database)
    const identities = db.select().from(installation).all()
    const identity = identities[0]
    const key = readFileSync(join(stage, 'installation.key'))

    if (
      identities.length !== 1 ||
      !identity ||
      key.length !== 32 ||
      identity.installationId !== manifest.installationId ||
      identity.createdAt !== manifest.createdAt ||
      !/^[a-f0-9]{64}$/.test(identity.authorityEpoch ?? '')
    ) {
      throw restoreFailure()
    }

    verifyInstallationKey(key, identity.installationId, identity.keyVerifier)
    validateRestoreCredentials(db, key, identity.installationId)
    const markerBytes = readFileSync(join(stage, 'installation-state.json'))
    const markerValue = restoreJson(markerBytes, 16)
    assertRestoreVersion(markerValue)
    const marker = z
      .strictObject({
        version: z.literal(1),
        phase: z.literal('published'),
        installationId: z.uuid(),
        createdAt: z.iso.datetime(),
        verifier: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .parse(markerValue)
    const publication = await readPublication(stage, key)

    if (
      !publication ||
      marker.installationId !== identity.installationId ||
      marker.createdAt !== identity.createdAt
    ) {
      throw restoreFailure()
    }

    const archivedHead = manifest.migrations.length
    validateLegacySqliteBots(database, archivedHead, fromSqlite)
    if (hasLegacySqliteBots(archivedHead)) {
      const report = restoreReport(db)
      if (report) {
        const shared = db
          .select({ id: workspace.id, organizationId: workspace.organizationId })
          .from(workspace)
          .all()
        validateArchivedWorkspacePolicies(
          report,
          new Set(shared.filter((scope) => scope.organizationId).map((scope) => scope.id)),
        )
      }
    }

    await migrateInstallation(db, folder)
    validateSchema(database, migrations, migrations.length)
    validateRows(database)
    const collaborative = !!db.select().from(collaborativeMode).get()

    if (collaborative && !allowsCollaborativeOrigin(new URL(origin))) {
      throw new OperationError('RESTORE_ORIGIN_INVALID', 'The dashboard needs a supported origin.')
    }

    await validateRestoreDomain(database)

    if (fromSqlite) {
      try {
        if (!collaborative) {
          throw unsupportedSqliteCutover()
        }

        writeSqliteCutoverSnapshot(database, stage)
        return
      } finally {
        key.fill(0)
      }
    }

    const savedOwner = db.select().from(owner).get()
    const credential =
      savedOwner && db.select().from(account).where(eq(account.userId, savedOwner.userId)).get()
    let hash: string | undefined
    if (savedOwner) {
      if (
        !credential?.password ||
        !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(credential.password) ||
        !ownerPasswordSchema.safeParse(password).success
      ) {
        throw new OperationError('RESTORE_PASSWORD_REQUIRED', 'New Owner password required.')
      }

      const matchesArchivedPassword = await verifyPassword({
        hash: credential.password,
        password: password ?? '',
      })

      if (matchesArchivedPassword) {
        throw new OperationError('RESTORE_PASSWORD_REUSED', 'Choose a new password.')
      }

      hash = await hashPassword(password ?? '')
    }
    const freshPrivateKey = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    }).privateKey.export({ format: 'jwk' })
    const restoredAt = Date.now()
    const resetCounts: Record<string, number> = {}
    const groups = db.select().from(accessGroup).all()
    const connections = db.select().from(connection).all()
    const pins = db.select().from(connectionCatalog).all()
    const setups = db.select().from(upstreamOAuthSetup).all()
    const catalog = db.select().from(catalogState).get()
    const retainedFloors = structuredClone(
      db.select().from(restoreState).get()?.value.catalog.retainedFloors ?? {},
    )
    for (const [catalogId, history] of Object.entries(catalog?.value.histories ?? {})) {
      const floors = retainedFloors[catalogId] ?? {
        minimumSequence: 0,
        providerFloors: {},
      }
      floors.minimumSequence = Math.max(floors.minimumSequence, history.sequence)
      for (const [providerId, provider] of Object.entries(history.providers)) {
        floors.providerFloors[providerId] = Math.max(
          floors.providerFloors[providerId] ?? 0,
          provider.revision,
        )
      }
      retainedFloors[catalogId] = floors
    }
    const currentFloors = catalog?.value.source
      ? retainedFloors[catalog.value.source.catalogId]
      : undefined
    const workspaceEvidence = collaborative
      ? archiveWorkspaceConnectionEvidence(key, identity.installationId)
      : undefined
    const report = restoreReportSchema.parse({
      version: 1,
      installationId: identity.installationId,
      exportTime: manifest.exportTime,
      restoredAt: new Date(restoredAt).toISOString(),
      sourceOrigin: manifest.canonicalOrigin,
      destinationOrigin: origin,
      changedOrigin: manifest.canonicalOrigin !== origin,
      resetCounts,
      owner: savedOwner ? 'new-login-required' : 'setup-required',
      ...(collaborative
        ? {
            collaborative: {
              operator: 'local-setup-required',
              workspaces: archivedWorkspacePolicies(db),
            },
          }
        : {}),
      clients: 'new-registration-and-authorization-required',
      groups: groups.map((group) => {
        return {
          id: group.id,
          name: group.name,
          revision: group.revision,
          state: 'review-required',
          policy: db
            .select()
            .from(accessGroupGrant)
            .all()
            .filter((grant) => grant.groupId === group.id)
            .map((grant) => {
              const tools = new Set(
                db
                  .select()
                  .from(connectionTool)
                  .all()
                  .filter((tool) => tool.connectionId === grant.connectionId)
                  .map((tool) => tool.id),
              )
              const policies = db
                .select()
                .from(toolPolicy)
                .all()
                .filter((policy) => {
                  return policy.groupId === group.id && tools.has(policy.toolId)
                })

              return {
                connectionId: grant.connectionId,
                mode: grant.mode,
                blockedToolIds: policies
                  .filter((policy) => policy.blocked)
                  .map((policy) => policy.toolId),
                selectedToolIds: policies
                  .filter((policy) => policy.selectedFingerprint !== null)
                  .map((policy) => policy.toolId),
              }
            }),
        }
      }),
      connections: connections.map((saved) => {
        const pin = pins.find((entry) => entry.connectionId === saved.id)?.snapshot
        const setup = setups.find((entry) => entry.connectionId === saved.id)
        const issuer = saved.oauthBinding?.issuer ?? setup?.issuer ?? null
        const appId = saved.oauthBinding?.appId ?? setup?.appId ?? null
        const shared = connections
          .filter((other) => {
            return (
              other.id !== saved.id &&
              other.oauthBinding?.issuer === issuer &&
              other.oauthBinding?.appId === appId
            )
          })
          .map((other) => other.id)

        return {
          id: saved.id,
          name: saved.name,
          category:
            saved.credentialType === 'oauth' ? 'oauth-fresh-consent' : 'static-binding-and-test',
          state: 'review-required',
          endpoint: saved.endpoint,
          network: saved.network,
          account: pin?.account ?? 'unverified',
          resource: pin?.resource ?? saved.oauthBinding?.resource ?? saved.endpoint,
          issuer,
          appId,
          oldCallback:
            issuer && appId
              ? upstreamOAuthCallback(manifest.canonicalOrigin, issuer, appId, saved.workspaceId)
              : null,
          newCallback:
            issuer && appId
              ? upstreamOAuthCallback(origin, issuer, appId, saved.workspaceId)
              : null,
          coupling: `Account labels are unverified. Known same issuer/app Connections: ${shared.join(', ') || 'none recorded'}. Shared provider apps/accounts may couple grants; each Connection requires independent repair.`,
          workspaceEvidence: workspaceEvidence?.(saved),
          oauthSetup: setup
            ? publicOAuthSetup(
                preparedSetupSchema.parse(
                  restoreOAuthValue(key, identity.installationId, 'setup', setup, setup.encrypted),
                ).setup,
              )
            : null,
        }
      }),
      catalog: {
        state: catalog?.value.source ? 'restored-unverified-current' : 'unconfigured',
        reviewedRevision: null,
        retainedFloors,
        minimumSequence: currentFloors?.minimumSequence ?? 0,
        providerFloors: currentFloors?.providerFloors ?? {},
        source: catalog?.value.source ?? null,
        keyIds: catalog?.value.source
          ? pinnedKeys(catalog.value.source.publicKeys).map((entry) => entry.keyId)
          : [],
        uncertainty:
          'Unknown post-backup key removals, tombstones and higher replay floors cannot be reconstructed. A fresh authenticated refresh proves retained or supplied lower bounds, never globally latest state.',
      },
      limits: [
        'Only Activity within 30 days of restore is retained.',
        'Stop the original before starting this recovered copy; restore cannot revoke a separately running original.',
        'Provider consent, app registration, resources and external tool effects are not restored. No tool was retried.',
        'Changed origins require exact new callback registration, client URLs and fresh management/consumer enrollment; DNS, TLS and reachability remain operator responsibilities.',
        ...(collaborative
          ? [
              'Use fresh stopped local operator setup and explicit GitHub confirmation. Linkage grants no Workspace role.',
              'Review each archived Shared Workspace roster and grants through the stopped CLI. A Workspace review leaves each provider repair pending.',
            ]
          : []),
      ],
    })
    db.transaction(() => {
      const inactiveTables = [
        'owner_bootstrap',
        'consumer_enrollment',
        'connection_update',
        'upstream_oauth_attempt',
        'consumer_record',
        ...(collaborative ? Object.keys(collaborativeResetTables) : []),
      ]
      for (const table of ['session', 'management_credential', ...inactiveTables]) {
        const rows = database.prepare(`SELECT * FROM "${table}"`).all()
        resetCounts[table] = rows.length
        for (const row of rows) {
          db.insert(restoreHistory)
            .values({
              id: randomUUID(),
              category: table,
              restoredAt,
              value: JSON.stringify(row),
            })
            .run()
        }
        if (inactiveTables.includes(table)) {
          database.prepare(`DELETE FROM "${table}"`).run()
        }
      }
      if (credential && hash) {
        const archivedCredential = database
          .prepare('SELECT * FROM account WHERE id = ?')
          .get(credential.id)
        db.insert(restoreHistory)
          .values({
            id: randomUUID(),
            category: 'owner-password',
            restoredAt,
            value: JSON.stringify(archivedCredential),
          })
          .run()
        db.update(account).set({ password: hash }).where(eq(account.id, credential.id)).run()
      }
      for (const table of ['client_authorization']) {
        resetCounts[table] = (
          database.prepare(`SELECT count(*) AS count FROM "${table}"`).get() as { count: number }
        ).count
      }
      if (collaborative) {
        resetCounts.user_client_authorization = database
          .prepare('UPDATE user_client_authorization SET revoked_at = ? WHERE revoked_at IS NULL')
          .run(restoredAt).changes
        resetCounts.collaborative_invitation = database
          .prepare(
            "UPDATE collaborative_invitation SET status = 'canceled' WHERE status = 'pending'",
          )
          .run().changes
      }
      if (catalog) {
        for (const history of Object.values(catalog.value.histories)) {
          history.restoredUnverifiedCurrent = true
        }
        catalog.value.nextAttemptAt = null
        db.update(catalogState).set({ value: catalog.value }).run()
      }
      db.update(installation)
        .set({
          authorityEpoch: randomBytes(32).toString('hex'),
          recoveryOrigin: origin,
        })
        .run()
      database
        .prepare('DELETE FROM tool_call_outcome WHERE started_at < ?')
        .run(restoredAt - 30 * 86400_000)
      report.resetCounts = resetCounts
      const reportJson = sql`${serializeRestoreReport(report)}`
      db.insert(restoreState)
        .values({ value: reportJson })
        .onConflictDoUpdate({
          target: restoreState.singleton,
          set: { value: reportJson },
        })
        .run()

      if (collaborative) {
        return
      }

      const work = createBackupFence()
      const consumer = createConsumerService(
        db,
        key,
        identity.installationId,
        createOwnerService(db, identity.installationId, work),
        work,
      )
      const issuer = `${origin}/oauth`
      consumer.configure(issuer)
      consumer.records.set('Keys', issuer, {
        keys: [
          {
            ...freshPrivateKey,
            kid: randomBytes(16).toString('hex'),
            alg: 'RS256',
            use: 'sig',
          },
        ],
        cookies: [randomBytes(32).toString('base64url')],
      })
    })
    validateRows(database)
    boundRestoreRows(database)
    await validateRestoreDomain(database)
    validateRestoreCredentials(db, key, identity.installationId)
    writeFileSync(join(stage, 'restore-report.json'), `${serializeRestoreReport(report)}\n`, {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    })
    database.pragma('wal_checkpoint(TRUNCATE)')
    key.fill(0)
  } finally {
    database.close()
  }
}
process.once('message', (input: unknown) => {
  validate(input).then(
    () => {
      process.send?.({ ok: true }, () => process.disconnect())
    },
    (error: unknown) => {
      process.send?.(
        {
          ok: false,
          code: error instanceof OperationError ? error.code : 'BACKUP_INVALID',
        },
        () => process.disconnect(),
      )
    },
  )
})
