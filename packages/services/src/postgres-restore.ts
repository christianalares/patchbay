import { randomBytes, randomUUID } from 'node:crypto'
import { open, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { type ArchivedWorkspaceConnectionEvidence, restoreReportSchema } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { ZodError } from 'zod'
import { verifyInstallationKey } from './installation-key.js'
import {
  readPublication,
  verifyPublicationIdentity,
  writePublication,
} from './installation-publication.js'
import { postgresUpstreamOAuthCallback } from './oauth-guidance.js'
import { openPostgresDatabase } from './postgres-database.js'
import {
  applyPostgresMigrations,
  createPostgresJournal,
  hasPostgresRevealableBotTokens,
  postgresMigrations,
} from './postgres-migrations.js'
import { archivedPostgresWorkspacePolicies } from './postgres-recovery-state.js'
import { restoreState } from './postgres-schema.js'
import {
  boundPostgresSnapshot,
  parsePostgresSnapshot,
  postgresSnapshotMigrationCount,
  postgresSnapshotName,
  postgresTable,
  validatePostgresSnapshot,
} from './postgres-snapshot.js'
import {
  type PostgresSnapshot,
  type PostgresSnapshotTable,
  postgresSnapshotRecords,
  retiredPostgresRecords,
} from './postgres-snapshot-records.js'
import { postgresGrantBinding } from './postgres-upstream-credentials.js'
import {
  type BackupManifest,
  restoreFailure,
  serializeRestoreReport,
  unsupportedSqliteCutover,
} from './restore-format.js'
import { allowsCollaborativeOrigin } from './server-configuration.js'
import { incompatiblePostgresDestination } from './stopped-postgres.js'
import { grantSchema } from './upstream-oauth-profile.js'
import { upstreamOAuthSecretStore } from './upstream-oauth-secret.js'

async function requireEmptyDatabase(db: NodePgDatabase) {
  const {
    rows: [target],
  } = await db.execute<{ empty: boolean }>(sql`
    SELECT
      NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_namespace
        WHERE nspname NOT IN ('public', 'pg_catalog', 'pg_toast', 'information_schema')
          AND nspname !~ '^pg_(temp|toast_temp)_[0-9]+$'
      ) AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend
        WHERE refclassid = 'pg_catalog.pg_namespace'::pg_catalog.regclass
          AND refobjid = 'public'::pg_catalog.regnamespace
      ) AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_extension WHERE extname <> 'plpgsql'
      ) AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_event_trigger)
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication)
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_stat_subscription)
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_foreign_server)
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_foreign_data_wrapper)
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_largeobject_metadata) AS empty
  `)
  if (!target?.empty) {
    throw incompatiblePostgresDestination()
  }
}

async function importRows(
  db: NodePgDatabase,
  name: PostgresSnapshotTable,
  records: readonly Record<string, unknown>[],
  signal: AbortSignal,
) {
  const table = postgresTable(name)
  for (let offset = 0; offset < records.length; offset += 8) {
    signal.throwIfAborted()
    const batch = JSON.stringify(records.slice(offset, offset + 8))
    // Only release-owned table identifiers are interpolated. JSON values are a single bound parameter.
    await db.execute(sql`
      INSERT INTO ${table} SELECT * FROM pg_catalog.jsonb_populate_recordset(NULL::${table}, ${batch}::jsonb)
    `)
  }
}

async function importPostgresSnapshot(
  db: NodePgDatabase,
  snapshot: PostgresSnapshot,
  migrationCount: number,
  epoch: string,
  origin: string,
  restoredAt: number,
  signal: AbortSignal,
) {
  const resetCounts: Record<string, number> = {}
  const retired = Object.keys(retiredPostgresRecords) as (keyof typeof retiredPostgresRecords)[]
  for (const name of Object.keys(postgresSnapshotRecords) as PostgresSnapshotTable[]) {
    if (name === 'restore_state' || retired.some((table) => table === name)) {
      continue
    }

    const records = snapshot[name].map(({ raw }) => raw)
    if (name === 'installation' && records[0]) {
      records[0] = { ...records[0], authority_epoch: epoch, recovery_origin: origin }
    }
    if (name === 'connection') {
      resetCounts.upstream_oauth = 0
      for (const [index, record] of records.entries()) {
        if (record.credential_type === 'oauth') {
          resetCounts.upstream_oauth++
          records[index] = {
            ...record,
            encrypted_credential: null,
            oauth_refresh_pending: false,
            workspace_credential_provenance: null,
            workspace_credential_paused: false,
            credential_status: 'reauth-required',
          }
        }
      }
    }
    if (name === 'user_client_authorization' || name === 'bot_token') {
      resetCounts[name] = 0
      for (const [index, record] of records.entries()) {
        if (record.revoked_at === null) {
          resetCounts[name]++
          records[index] = { ...record, revoked_at: restoredAt }
        }
      }
    }
    if (name !== 'bot_token' || hasPostgresRevealableBotTokens(migrationCount)) {
      await importRows(db, name, records, signal)
    }
  }

  for (const name of retired) {
    const records = snapshot[name]
    resetCounts[name] = records.length
    await importRows(
      db,
      'restore_history',
      records.map(({ raw }) => ({
        id: randomUUID(),
        category: name,
        value: raw,
        epoch: snapshot.installation[0]?.row.authorityEpoch,
        restored_at: restoredAt,
      })),
      signal,
    )
  }

  return resetCounts
}

async function buildReport(
  db: NodePgDatabase,
  manifest: BackupManifest,
  snapshot: PostgresSnapshot,
  origin: string,
  restoredAt: number,
  resetCounts: Record<string, number>,
  oauthSecrets: ReturnType<typeof upstreamOAuthSecretStore>,
  slackClientId?: string,
) {
  const personalWorkspaceIds = new Set(
    snapshot.workspace.filter(({ row }) => row.personalOwnerId !== null).map(({ row }) => row.id),
  )
  const bots = new Map(
    snapshot.bot
      .filter(({ row }) => personalWorkspaceIds.has(row.workspaceId))
      .map(({ row }) => [row.id, row]),
  )
  const grants = new Map<
    string,
    NonNullable<ArchivedWorkspaceConnectionEvidence['personalBotGrants']>
  >()
  for (const { row } of snapshot.bot_connection_grant) {
    const saved = bots.get(row.botId)
    if (saved) {
      const entries = grants.get(row.connectionId) ?? []
      entries.push({ id: saved.id, name: saved.name, mode: row.mode, selections: row.selections })
      grants.set(row.connectionId, entries)
    }
  }

  return restoreReportSchema.parse({
    version: 1,
    installationId: manifest.installationId,
    exportTime: manifest.exportTime,
    restoredAt: new Date(restoredAt).toISOString(),
    sourceOrigin: manifest.canonicalOrigin,
    destinationOrigin: origin,
    changedOrigin: manifest.canonicalOrigin !== origin,
    resetCounts,
    owner: 'setup-required',
    collaborative: {
      operator: 'local-setup-required',
      workspaces: await archivedPostgresWorkspacePolicies(db, true),
    },
    clients: 'new-registration-and-authorization-required',
    groups: [],
    connections: snapshot.connection.map(({ row: saved }) => {
      const provenance = saved.workspaceCredentialProvenance
      const binding = saved.oauthBinding
      const oldCallback =
        binding && saved.encryptedCredential
          ? grantSchema.parse(
              oauthSecrets.decrypt('grant', postgresGrantBinding(saved), saved.encryptedCredential),
            ).prepared.callback
          : null
      return {
        id: saved.id,
        name: saved.name,
        category: binding ? 'oauth-fresh-consent' : 'static-binding-and-test',
        state: 'review-required',
        endpoint: saved.endpoint,
        network: saved.network,
        account: 'unverified',
        resource: binding?.resource || saved.endpoint,
        issuer: binding?.issuer ?? null,
        appId: binding?.appId ?? null,
        oldCallback,
        newCallback: binding
          ? postgresUpstreamOAuthCallback(origin, binding.setup, saved.workspaceId, slackClientId)
          : null,
        oauthSetup: null,
        coupling:
          'Shared provider accounts may couple grants. Review and repair each Connection independently.',
        workspaceEvidence: {
          workspaceId: saved.workspaceId,
          personalBotGrants: (grants.get(saved.id) ?? []).sort((a, b) => a.id.localeCompare(b.id)),
          providerBindings: provenance
            ? [
                {
                  scopeId: null,
                  label: 'Connection credential',
                  ...provenance.provider,
                  ...(provenance.authority === 'team'
                    ? { attestedResource: provenance.attestation.resource }
                    : {}),
                },
              ]
            : [],
        },
      }
    }),
    catalog: {
      state: 'unconfigured',
      reviewedRevision: null,
      minimumSequence: 0,
      providerFloors: {},
      source: null,
      keyIds: [],
      uncertainty: 'The PostgreSQL installation has no configured catalog.',
    },
    limits: [
      'Stop the original before starting the restored copy. The original retains its own authority.',
      'Use stopped operator setup and explicit GitHub confirmation. Linking an Installation Operator grants no Workspace role.',
      'Review each Shared Workspace in the stopped CLI and each Connection independently in its dashboard. Register and authorize clients again.',
      'Provider credential validity and external effects are outside this restore. No upstream request or tool invocation was made.',
    ],
  })
}

export async function commitPostgresRestore(input: {
  stage: string
  plaintext: string
  manifest: BackupManifest
  environmentKey?: Buffer
  slackClientId?: string
  connectionString: string
  origin: string
  signal: AbortSignal
  beforeCommit(): Promise<void>
}) {
  const { stage, manifest, signal, origin } = input
  if (!allowsCollaborativeOrigin(new URL(origin))) {
    throw new OperationError(
      'RESTORE_ORIGIN_INVALID',
      'Choose an HTTPS origin or a loopback HTTP development origin for the restored collaborative installation.',
    )
  }

  const migrations = postgresMigrations()
  const count =
    manifest.version === 2 ? postgresSnapshotMigrationCount(manifest.migrations) : migrations.length
  const key = await readFile(join(stage, 'installation.key'), { signal })
  let storage: Awaited<ReturnType<typeof openPostgresDatabase>> | undefined
  let committed = false
  try {
    const publication = await readPublication(stage, key)
    if (
      publication?.phase !== 'published' ||
      publication.storage !== (manifest.version === 2 ? 'postgresql' : undefined)
    ) {
      throw restoreFailure()
    }
    const bytes = await readFile(join(stage, postgresSnapshotName), { signal })
    const [parseError, snapshot] = await tryCatch(() => parsePostgresSnapshot(bytes, count))
    bytes.fill(0)

    if (parseError) {
      if (manifest.version === 1 && parseError instanceof ZodError) {
        throw unsupportedSqliteCutover()
      }

      throw parseError
    }

    const identity = snapshot.installation[0]?.row
    if (
      !identity ||
      (publication.storage === 'postgresql' &&
        publication.authorityEpoch !== identity.authorityEpoch) ||
      identity.installationId !== manifest.installationId ||
      identity.createdAt !== manifest.createdAt
    ) {
      throw restoreFailure()
    }
    verifyPublicationIdentity(publication, identity)
    verifyInstallationKey(key, identity.installationId, identity.keyVerifier)
    if (input.environmentKey) {
      verifyInstallationKey(input.environmentKey, identity.installationId, identity.keyVerifier)
    }
    await validatePostgresSnapshot(snapshot, key, identity.installationId, count, signal)

    const database = await openPostgresDatabase(input.connectionString, signal)
    storage = database
    const epoch = randomBytes(32).toString('hex')
    const restoredAt = Date.now()
    const report = await database.transaction(async (db) => {
      await requireEmptyDatabase(db)
      await createPostgresJournal(db)
      await applyPostgresMigrations(db, migrations)
      const resetCounts = await importPostgresSnapshot(
        db,
        snapshot,
        count,
        epoch,
        origin,
        restoredAt,
        signal,
      )
      const next = await buildReport(
        db,
        manifest,
        snapshot,
        origin,
        restoredAt,
        resetCounts,
        upstreamOAuthSecretStore(key, identity.installationId),
        input.slackClientId,
      )
      const reportText = serializeRestoreReport(next)
      await db.insert(restoreState).values({ value: next })
      // A successful recovery can itself be backed up, including its new report and retired authority.
      await boundPostgresSnapshot(db, migrations.length, signal)

      writePublication(stage, key, { ...publication, storage: 'postgresql', authorityEpoch: epoch })
      await rm(join(stage, postgresSnapshotName))
      await rm(input.plaintext)
      for (const name of ['installation.key', 'restore-report.json']) {
        const file = await open(join(stage, name), name === 'installation.key' ? 'r' : 'wx', 0o600)
        try {
          if (name === 'restore-report.json') {
            await file.writeFile(`${reportText}\n`)
          }
          await file.sync()
        } finally {
          await file.close()
        }
      }
      await input.beforeCommit()
      return next
    })
    committed = true

    return { report, database }
  } finally {
    key.fill(0)
    if (!committed) {
      await storage?.close()
    }
  }
}
