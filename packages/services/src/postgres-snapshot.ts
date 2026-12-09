import type { FileHandle } from 'node:fs/promises'
import {
  connectionCredentialSchema,
  isReservedUpstreamHeader,
  personalShortcutPrefix,
} from '@patchbay/contracts'
import { tryCatch } from '@patchbay/utils'
import { sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { canonical } from './catalog-validation.js'
import { connectionSecretStore } from './connection-secret.js'
import { scopedShortcutName } from './connection-shortcut-name.js'
import { definitionSchema } from './consumer-tools.js'
import {
  hasLegacyPostgresBots,
  hasPostgresBotTokenSuffix,
  hasPostgresClientConnectionGrants,
  hasPostgresClientDismissal,
  hasPostgresClientWorkspaceLimit,
  hasPostgresOpenapiSchema,
  hasPostgresProviderOAuth,
  hasPostgresRecoverySchema,
  hasPostgresSkillLocalSyncPrefix,
  hasPostgresSkills,
  postgresMigrationIdentity,
  postgresMigrations,
} from './postgres-migrations.js'
import {
  type PostgresSnapshot,
  type PostgresSnapshotRow,
  type PostgresSnapshotTable,
  postgresSnapshotRecords,
  retiredPostgresRecords,
} from './postgres-snapshot-records.js'
import {
  assertPostgresOAuthGrant,
  postgresGrantBinding,
  postgresOAuthProfile,
} from './postgres-upstream-credentials.js'
import { validateRestoredConsumerRecord } from './restore-credentials.js'
import {
  maxPostgresSnapshotBytes,
  maxRestoreReportBytes,
  type PostgresRestoreManifest,
  restoreFailure,
  restoreJson,
} from './restore-format.js'
import { validateRestoreConnectionSettings } from './restore-profiles.js'
import { retiredBotTables } from './retired-bot-recovery.js'
import { workspaceCredentialSource } from './shared-connection-credentials.js'
import { validateSkillBundle } from './skill-bundles.js'
import { toolDefinitionFingerprint } from './tool-fingerprint.js'
import { prepareOpenapi } from './tool-preparation.js'

import { grantSchema, mcpOAuthResource } from './upstream-oauth-profile.js'
import { upstreamOAuthSecretStore } from './upstream-oauth-secret.js'
import { assertWorkspaceOAuthNetwork } from './workspace-connection-network.js'

export const postgresSnapshotName = 'postgres.json'
export const maxPostgresSnapshotRows = 50_000
const maxRow = 1024 * 1024 + 4096
const tables = Object.keys(postgresSnapshotRecords) as PostgresSnapshotTable[]
const recoveryTables = new Set(['restore_history', 'restore_state'])
const botTables = new Set<string>(retiredBotTables)
const invitationMigrations = new Map([
  ['collaborative_invitation', 4],
  ['workspace_invitation_consent', 4],
  ['account_invitation', 5],
])

function hasSnapshotTable(name: PostgresSnapshotTable, applied: number) {
  if (name === 'personal_skill' || name === 'user_client_skill_access') {
    return hasPostgresSkills(applied)
  }
  if (botTables.has(name)) {
    return hasLegacyPostgresBots(applied)
  }

  const invitationMigration = invitationMigrations.get(name)
  if (invitationMigration !== undefined) {
    return applied >= invitationMigration
  }
  return !recoveryTables.has(name) || hasPostgresRecoverySchema(applied)
}

function absentNullableColumns(name: PostgresSnapshotTable, applied: number) {
  const columns = []
  if (name === 'collaborative_invitation' && !hasSnapshotTable('account_invitation', applied)) {
    columns.push('used_at')
  }
  if (name === 'bot_token' && !hasPostgresBotTokenSuffix(applied)) {
    columns.push('suffix')
  }
  if (name === 'workspace' && !hasPostgresSkillLocalSyncPrefix(applied)) {
    columns.push('skill_local_sync_prefix')
  }
  if (name === 'user_client_authorization') {
    if (!hasPostgresClientDismissal(applied)) {
      columns.push('dismissed_at')
    }
    if (!hasPostgresClientConnectionGrants(applied)) {
      columns.push('connection_grants')
    }
    if (!hasPostgresClientWorkspaceLimit(applied)) {
      columns.push('allowed_workspace_ids')
    }
  }

  return columns
}

export function postgresSnapshotMigrationCount(migrations: PostgresRestoreManifest['migrations']) {
  const supported = postgresMigrations()
  if (
    migrations.length < 2 ||
    migrations.length > supported.length ||
    canonical(supported.slice(0, migrations.length).map(postgresMigrationIdentity)) !==
      canonical(migrations)
  ) {
    throw restoreFailure('BACKUP_INCOMPATIBLE')
  }

  return migrations.length
}

export function postgresTable(name: PostgresSnapshotTable) {
  return sql`public.${sql.identifier(postgresSnapshotRecords[name].name)}`
}

export async function assertPostgresSnapshotRelations(db: NodePgDatabase, applied: number) {
  const expected: string[] = tables.filter((name) => hasSnapshotTable(name, applied))
  if (hasPostgresProviderOAuth(applied)) {
    expected.push('upstream_oauth_attempt')
  }
  expected.sort()
  const { rows } = await db.execute<{ name: string; regular: boolean }>(sql`
    SELECT relname AS name,
      relkind = 'r' AND relpersistence = 'p' AND NOT relrowsecurity
        AND NOT relhassubclass AND NOT relhasrules AS regular
    FROM pg_catalog.pg_class
    WHERE relnamespace = 'public'::pg_catalog.regnamespace AND relkind NOT IN ('i', 'I', 't')
    LIMIT ${expected.length + 1}
  `)
  if (
    rows.some((row) => !row.regular) ||
    canonical(rows.map(({ name }) => name).sort()) !== canonical(expected)
  ) {
    throw restoreFailure('BACKUP_INCOMPATIBLE')
  }
}

export async function boundPostgresSnapshot(
  db: NodePgDatabase,
  applied: number,
  signal: AbortSignal,
) {
  let remaining = maxPostgresSnapshotBytes - 1024
  let remainingRows = maxPostgresSnapshotRows
  const plan = new Map<PostgresSnapshotTable, number>()
  for (const name of tables) {
    signal.throwIfAborted()
    if (!hasSnapshotTable(name, applied)) {
      continue
    }

    const limit = name === 'restore_state' ? 1 : remainingRows
    const query = postgresSnapshotRows(name)
    const {
      rows: [size],
    } = await db.execute<{ bytes: string; largest: number; count: number }>(sql`
      SELECT coalesce(sum(octet_length(value)), 0) AS bytes,
        coalesce(max(octet_length(value)), 0) AS largest, count(*)::integer AS count
      FROM (${query} LIMIT ${limit + 1}) AS bounded
    `)
    if (
      !size ||
      size.largest > postgresRowLimit(name) ||
      size.count > limit ||
      Number(size.bytes) + size.count > remaining
    ) {
      throw restoreFailure('BACKUP_INCOMPATIBLE')
    }

    plan.set(name, size.count)
    remaining -= Number(size.bytes) + size.count
    if (name !== 'restore_state') {
      remainingRows -= size.count
    }
  }

  return plan
}

export function postgresRowLimit(name: PostgresSnapshotTable) {
  return name === 'restore_state' ? maxRestoreReportBytes + 1024 : maxRow
}

function postgresSnapshotRows(name: PostgresSnapshotTable) {
  // An offline export retains rate-limit history. An interrupted call's short-lived
  // concurrency reservation has no meaning in a restored installation.
  const filter =
    name === 'consumer_attempt' ? sql`WHERE saved.purpose <> 'tool-active'` : sql.empty()
  return sql`SELECT row_to_json(saved)::text AS value FROM ${postgresTable(name)} AS saved ${filter}`
}

export async function capturePostgresSnapshot(
  db: NodePgDatabase,
  applied: number,
  file: FileHandle,
  signal: AbortSignal,
) {
  // Size and capture share the same repeatable-read snapshot.
  const plan = await boundPostgresSnapshot(db, applied, signal)
  await file.writeFile('{')
  // Older exports included empty recovery tables even before those tables existed.
  const snapshotTables = tables.filter(
    (name) => recoveryTables.has(name) || hasSnapshotTable(name, applied),
  )
  for (const [index, name] of snapshotTables.entries()) {
    signal.throwIfAborted()
    await file.writeFile(`${index ? ',' : ''}"${name}":[`)
    const expected = plan.get(name) ?? 0
    if (expected > 0) {
      const query = postgresSnapshotRows(name)
      // Single rows can be large. The cursor bounds each network read.
      await db.execute(sql`DECLARE patchbay_snapshot NO SCROLL CURSOR FOR ${query}`)
      try {
        let count = 0
        while (count < expected) {
          signal.throwIfAborted()
          const { rows } = await db.execute<{ value: string }>(sql`FETCH 8 FROM patchbay_snapshot`)
          if (!rows.length || rows.length > expected - count) {
            throw restoreFailure()
          }
          for (const { value } of rows) {
            await file.writeFile(`${count ? ',' : ''}${value}`)
            count++
          }
        }
      } finally {
        if (!signal.aborted) {
          await db.execute(sql`CLOSE patchbay_snapshot`)
        }
      }
    }
    await file.writeFile(']')
  }
  await file.writeFile('}')
}

export function parsePostgresSnapshot(bytes: Buffer, applied: number): PostgresSnapshot {
  if (bytes.length > maxPostgresSnapshotBytes) {
    throw restoreFailure()
  }
  const parsed = restoreJson(bytes, 40, 1_200_000)
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Object.keys(parsed).some((name) => !Object.hasOwn(postgresSnapshotRecords, name))
  ) {
    throw restoreFailure()
  }

  let count = 0
  const rows = tables.map((name) => {
    const legacyTable = !recoveryTables.has(name) && !hasSnapshotTable(name, applied)
    const values: unknown =
      legacyTable && !Object.hasOwn(parsed, name) ? [] : Reflect.get(parsed, name)
    if (!Array.isArray(values) || (legacyTable && values.length !== 0)) {
      throw restoreFailure()
    }
    if (name !== 'restore_state') {
      count += values.length
    }
    if (count > maxPostgresSnapshotRows || (name === 'restore_state' && values.length > 1)) {
      throw restoreFailure()
    }
    const rowLimit = postgresRowLimit(name)
    const absentColumns = absentNullableColumns(name, applied)

    return [
      name,
      values.map((value: unknown) => {
        if (Buffer.byteLength(JSON.stringify(value)) > rowLimit) {
          throw restoreFailure()
        }

        return postgresSnapshotRecords[name].parse(value, absentColumns)
      }),
    ] as const
  })

  // Each key is paired with its corresponding parser above.
  return Object.fromEntries(rows) as PostgresSnapshot
}

function indexBy<Row>(values: { row: Row }[], identify: (row: Row) => string) {
  const index = new Map(values.map(({ row }) => [identify(row), row]))
  if (index.size !== values.length) {
    throw restoreFailure()
  }

  return index
}

function validateWorkspaces(snapshot: PostgresSnapshot) {
  const accounts = indexBy(snapshot.collaborative_account, (row) => row.userId)
  const users = indexBy(snapshot.collaborative_user, (row) => row.id)
  const organizations = indexBy(snapshot.collaborative_organization, (row) => row.id)
  const workspaces = indexBy(snapshot.workspace, (row) => row.id)
  const personalOwners = new Set<string>()
  const sharedOrganizations = new Set<string>()
  for (const scope of workspaces.values()) {
    if (scope.organizationId) {
      if (
        sharedOrganizations.has(scope.organizationId) ||
        scope.personalOwnerId !== null ||
        scope.skillLocalSyncPrefix !== null ||
        !scope.shortcutPrefix ||
        organizations.get(scope.organizationId)?.slug !== scope.id
      ) {
        throw restoreFailure()
      }
      sharedOrganizations.add(scope.organizationId)
    } else {
      if (
        !scope.personalOwnerId ||
        personalOwners.has(scope.personalOwnerId) ||
        scope.shortcutPrefix !== null
      ) {
        throw restoreFailure()
      }
      personalOwners.add(scope.personalOwnerId)
    }
  }
  if (
    sharedOrganizations.size !== organizations.size ||
    accounts.size !== users.size ||
    personalOwners.size !== users.size ||
    [...users.keys()].some((id) => !accounts.has(id) || !personalOwners.has(id))
  ) {
    throw restoreFailure()
  }

  const members = indexBy(snapshot.collaborative_member, (row) => row.id)
  const owners = new Set<string>()
  for (const member of members.values()) {
    if (!organizations.has(member.organizationId) || !users.has(member.userId)) {
      throw restoreFailure()
    }
    if (member.role === 'owner') {
      owners.add(member.organizationId)
    }
  }
  if (owners.size !== organizations.size) {
    throw restoreFailure()
  }

  return { workspaces, members, users }
}

async function validateSkills(
  snapshot: PostgresSnapshot,
  workspaces: Map<string, PostgresSnapshotRow<'workspace'>>,
  signal: AbortSignal,
) {
  const skills = indexBy(snapshot.personal_skill, (row) => row.id)
  const authorizations = indexBy(snapshot.user_client_authorization, (row) => row.id)
  const grants = indexBy(
    snapshot.user_client_skill_access,
    (row) => `${row.authorizationId}:${row.workspaceId}`,
  )
  const names = new Set<string>()
  for (const skill of skills.values()) {
    signal.throwIfAborted()
    const name = `${skill.workspaceId}:${skill.name}`
    if (!workspaces.get(skill.workspaceId)?.personalOwnerId || (skill.enabled && names.has(name))) {
      throw restoreFailure()
    }
    if (skill.enabled) {
      names.add(name)
    }
    const [error, bundle] = await tryCatch(() => {
      return validateSkillBundle(skill.files.map((file) => ({ ...file, encoding: 'base64' })))
    })
    if (error || bundle.name !== skill.name || bundle.description !== skill.description) {
      throw restoreFailure()
    }
  }
  for (const grant of grants.values()) {
    const authorization = authorizations.get(grant.authorizationId)
    if (
      !authorization ||
      workspaces.get(grant.workspaceId)?.personalOwnerId !== authorization.userId
    ) {
      throw restoreFailure()
    }
  }
}

async function validateConnection(
  saved: PostgresSnapshotRow<'connection'>,
  workspace: PostgresSnapshotRow<'workspace'> | undefined,
  members: ReadonlyMap<string, PostgresSnapshotRow<'collaborative_member'>>,
  users: ReadonlyMap<string, PostgresSnapshotRow<'collaborative_user'>>,
  secrets: ReturnType<typeof connectionSecretStore>,
  oauthSecrets: ReturnType<typeof upstreamOAuthSecretStore>,
  signal: AbortSignal,
) {
  const settings = validateRestoreConnectionSettings(saved)
  const { encryptedCredential, oauthBinding, workspaceCredentialProvenance: provenance } = saved
  const oauth = saved.credentialType === 'oauth'
  const setup = oauthBinding?.setup
  const resource =
    setup &&
    (saved.adapter === 'remote-mcp'
      ? mcpOAuthResource(saved.endpoint, setup.resource)
      : setup.resource)
  if (
    !workspace ||
    (saved.adapter === 'openapi') !== (saved.openapiDocument !== null) ||
    saved.shortcutName !==
      scopedShortcutName(saved.name, workspace.shortcutPrefix ?? personalShortcutPrefix) ||
    (saved.credentialType === 'header' &&
      (!saved.headerName || isReservedUpstreamHeader(saved.headerName))) ||
    (saved.credentialType !== 'header' && saved.headerName !== null) ||
    (!oauth && (saved.credentialType === 'none') !== (encryptedCredential === null)) ||
    oauth !== !!oauthBinding ||
    (oauth &&
      (!setup ||
        setup.issuer !== oauthBinding?.issuer ||
        setup.appId !== oauthBinding?.appId ||
        (resource ?? '') !== oauthBinding?.resource ||
        (!encryptedCredential && saved.credentialStatus === 'ready'))) ||
    (saved.oauthRefreshPending && (!oauth || !encryptedCredential)) ||
    (saved.credentialType === 'none' &&
      (saved.workspaceCredentialPaused || saved.credentialStatus !== 'ready')) ||
    (!!workspace.organizationId && encryptedCredential !== null) !== (provenance !== null)
  ) {
    throw restoreFailure()
  }

  if (provenance) {
    const { issuer, resource, subject } = provenance.provider
    const source = workspaceCredentialSource(
      saved,
      {
        ...provenance,
        provider: {
          ...(issuer === undefined ? {} : { issuer }),
          ...(resource === undefined ? {} : { resource }),
          ...(subject === undefined ? {} : { subject }),
        },
      },
      null,
      saved.credentialGeneration,
    )
    const member = members.get(provenance.memberId)
    if (
      !source ||
      provenance.provider.issuer !== (oauthBinding?.issuer ?? saved.endpoint) ||
      !users.has(provenance.userId) ||
      (member &&
        (member.userId !== provenance.userId ||
          member.organizationId !== workspace.organizationId)) ||
      (!saved.workspaceCredentialPaused && source.kind === 'member' && !member)
    ) {
      throw restoreFailure()
    }
  }
  const grant =
    oauth && encryptedCredential
      ? grantSchema.parse(
          oauthSecrets.decrypt('grant', postgresGrantBinding(saved), encryptedCredential),
        )
      : undefined
  if (setup) {
    assertWorkspaceOAuthNetwork(saved.workspaceId, setup)
  }
  if (grant) {
    assertPostgresOAuthGrant(saved, grant)
  }
  if (encryptedCredential && !oauth) {
    restoreJson(Buffer.from(encryptedCredential))
    const secret = await secrets.decrypt(saved, encryptedCredential)
    connectionCredentialSchema.parse({ ...settings.credential, secret })
  }
  if (saved.openapiDocument !== null) {
    await prepareOpenapi(
      saved.openapiDocument,
      settings,
      saved.targetRevision,
      signal,
      setup ? postgresOAuthProfile(setup, grant) : undefined,
    )
  }
}

export async function validatePostgresSnapshot(
  snapshot: PostgresSnapshot,
  key: Buffer,
  installationId: string,
  migrationCount: number,
  signal: AbortSignal,
) {
  if (
    snapshot.installation.length !== 1 ||
    snapshot.collaborative_mode.length !== 1 ||
    snapshot.restore_state.length > 1 ||
    (!hasPostgresRecoverySchema(migrationCount) &&
      (snapshot.restore_state.length || snapshot.restore_history.length))
  ) {
    throw restoreFailure()
  }
  const report = snapshot.restore_state[0]?.row.value
  if (
    report &&
    (report.installationId !== installationId ||
      !report.collaborative ||
      report.groups.length ||
      report.catalog.state !== 'unconfigured' ||
      (!hasPostgresProviderOAuth(migrationCount) &&
        report.connections.some((item) => item.category === 'oauth-fresh-consent')) ||
      (!hasLegacyPostgresBots(migrationCount) &&
        report.collaborative.workspaces.some((item) => item.bots.length)))
  ) {
    throw restoreFailure('BACKUP_INCOMPATIBLE')
  }

  const { workspaces, members, users } = validateWorkspaces(snapshot)
  await validateSkills(snapshot, workspaces, signal)
  const connections = indexBy(snapshot.connection, (row) => row.id)
  const tools = indexBy(snapshot.connection_tool, (row) => row.id)
  const secrets = connectionSecretStore(key, installationId)
  const oauthSecrets = upstreamOAuthSecretStore(key, installationId)
  for (const saved of connections.values()) {
    signal.throwIfAborted()
    if (
      (saved.adapter === 'openapi' && !hasPostgresOpenapiSchema(migrationCount)) ||
      (saved.credentialType === 'oauth' && !hasPostgresProviderOAuth(migrationCount))
    ) {
      throw restoreFailure('BACKUP_INCOMPATIBLE')
    }
    await validateConnection(
      saved,
      workspaces.get(saved.workspaceId),
      members,
      users,
      secrets,
      oauthSecrets,
      signal,
    )
  }

  const names = new Set<string>()
  for (const tool of tools.values()) {
    signal.throwIfAborted()
    const saved = connections.get(tool.connectionId)
    const name = `${tool.connectionId}:${tool.name}`
    if (
      !saved ||
      names.has(name) ||
      (tool.available && !tool.definition) ||
      (tool.classificationObservationRevision ?? 0) > tool.observationRevision
    ) {
      throw restoreFailure()
    }
    names.add(name)
    if (tool.definition) {
      const raw = restoreJson(Buffer.from(tool.definition))
      const definition = definitionSchema.parse(raw)
      if (
        definition.name !== tool.name ||
        !tool.available ||
        tool.fingerprint !== toolDefinitionFingerprint(saved.adapter, raw, saved.targetRevision)
      ) {
        throw restoreFailure()
      }
    }
  }

  const bots = indexBy(snapshot.bot, (row) => row.id)
  for (const { row, raw } of snapshot.bot) {
    if (!workspaces.has(row.workspaceId) || row.name !== raw.name) {
      throw restoreFailure()
    }
  }
  // The retired rows never reach INSERT, so enforce their historical unique keys here.
  indexBy(snapshot.bot_token, (row) => row.id)
  indexBy(snapshot.bot_token, (row) => row.digest)
  indexBy(snapshot.bot_connection_grant, (row) => `${row.botId}:${row.connectionId}`)

  for (const { row, raw } of snapshot.bot_token) {
    if (
      !bots.has(row.botId) ||
      row.name !== raw.name ||
      (row.suffix === null && hasPostgresBotTokenSuffix(migrationCount)) ||
      (row.expiresAt !== null && row.expiresAt <= row.createdAt)
    ) {
      throw restoreFailure()
    }
  }

  for (const { row: grant } of [
    ...snapshot.member_connection_grant,
    ...snapshot.bot_connection_grant,
  ]) {
    const saved = connections.get(grant.connectionId)
    if (!saved) {
      throw restoreFailure()
    }
    if ('botId' in grant) {
      if (bots.get(grant.botId)?.workspaceId !== saved.workspaceId) {
        throw restoreFailure()
      }
    } else {
      const organization = workspaces.get(saved.workspaceId)?.organizationId
      if (!organization || members.get(grant.memberId)?.organizationId !== organization) {
        throw restoreFailure()
      }
    }

    for (const [toolId, selection] of Object.entries(grant.selections)) {
      const tool = tools.get(toolId)
      if (
        !tool ||
        tool.connectionId !== grant.connectionId ||
        selection.selectedRevision > tool.observationRevision
      ) {
        throw restoreFailure()
      }
    }
  }
  const epoch = snapshot.installation[0]?.row.authorityEpoch
  for (const { row } of snapshot.consumer_record) {
    signal.throwIfAborted()
    validateRestoredConsumerRecord(row, key, installationId, epoch)
  }
  for (const { row } of snapshot.restore_history) {
    signal.throwIfAborted()
    const absentColumns =
      row.category === 'collaborative_invitation' && !Object.hasOwn(row.value, 'used_at')
        ? ['used_at']
        : []
    const retired = retiredPostgresRecords[row.category].parse(row.value, absentColumns)
    if (row.category === 'consumer_record') {
      validateRestoredConsumerRecord(retired.row, key, installationId, row.epoch)
    }
  }
}
