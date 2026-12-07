import { createHash } from 'node:crypto'
import {
  activityItemSchema,
  catalogDigestSchema,
  catalogSourceSchema,
  ownerIdentifierSchema,
  providerDefinitionSchema,
  restoreReportSchema,
  slackAppRegistrationSchema,
} from '@patchbay/contracts'
import { tryCatch } from '@patchbay/utils'
import type Database from 'better-sqlite3'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { z } from 'zod'
import { canonical, digest, pinnedKeys } from './catalog-validation.js'
import { restoredClientConnectionGrantsSchema } from './client-connection-grants.js'
import { maxSqliteClientGrantBytes } from './client-grant-cutover.js'
import { deriveConnectionShortcutName } from './connection-shortcut-name.js'
import { scopeFingerprint } from './credential-scopes.js'
import { collaborativeResetTables, validateRestoreCollaborative } from './restore-collaborative.js'
import { maxRestoreReportBytes, restoreFailure, restoreJson } from './restore-format.js'
import {
  restoreProvenanceSchema,
  validateRestoreConnectionSettings,
  validateRestorePin,
} from './restore-profiles.js'
import {
  accessGroup,
  accessGroupGrant,
  account,
  catalogState,
  clientAuthorization,
  connection,
  connectionCatalog,
  connectionTool,
  consumerAttempt,
  consumerEnrollment,
  installation,
  owner,
  ownerAttempt,
  restoreHistory,
  restoreState,
  toolCallOutcome,
  toolPolicy,
  upstreamOAuthApp,
  upstreamOAuthAttempt,
  upstreamOAuthSetup,
  user,
} from './schema.js'
import { prepareOpenapi, prepareTools } from './tool-preparation.js'

const integer = z.int().nonnegative()
const revision = z
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER - 1)
const nullableTime = integer.nullable()
const fingerprint = z.string().max(256).nullable()
const provider = z.strictObject({
  providerId: z.string().max(80),
  revision,
  digest: catalogDigestSchema,
  definitionJson: z.string().max(8 * 1024 * 1024),
  definition: providerDefinitionSchema.nullable(),
  reason: z.string().max(2000).nullable(),
  status: z.enum(['compatible', 'quarantined', 'withdrawn']),
  acquiredAt: integer,
  provenance: restoreProvenanceSchema,
})
const providers = z.record(z.string().max(80), provider)
const history = z.strictObject({
  origin: z.uuid(),
  sequence: integer,
  payloadDigest: catalogDigestSchema.nullable(),
  issuedAt: nullableTime,
  expiresAt: nullableTime,
  acceptedAt: nullableTime,
  envelope: z
    .string()
    .max(16 * 1024 * 1024)
    .nullable(),
  trusted: z.boolean(),
  failedCheck: z.boolean(),
  restoredUnverifiedCurrent: z.boolean(),
  providers,
})
export const restoreCatalogStateSchema = z.strictObject({
  revision: integer,
  source: catalogSourceSchema.nullable(),
  histories: z.record(z.string().max(80), history),
  local: providers,
  bundled: providers,
  lastAttemptAt: nullableTime,
  lastManualAt: nullableTime,
  nextAttemptAt: nullableTime,
  lastResult: z.string().max(120).nullable(),
})

function parse(text: string, depth = 32) {
  return restoreJson(Buffer.from(text), depth)
}

async function validateRestoredToolBatch(
  definitions: unknown[],
  targetRevision: number,
  credentialHeader: string | null,
) {
  const validate = (tools: unknown[]) => {
    return prepareTools(tools, targetRevision, AbortSignal.timeout(1000), credentialHeader)
  }
  const [error] = await tryCatch(() => validate(definitions))
  if (!error) {
    return
  }

  if (definitions.length === 1) {
    throw error
  }

  // Complex definitions can need their own worker deadline and memory budget.
  for (const definition of definitions) {
    await validate([definition])
  }
}

export function boundRestoreRows(database: Database.Database) {
  let count = 0
  let total = 0
  const tables = database
    .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
    .all() as { name: string }[]
  for (const { name } of tables) {
    const columns = database.prepare(`PRAGMA table_info("${name}")`).all() as {
      name: string
      type: string
      notnull: number
    }[]
    const rowCount = database.prepare(`SELECT count(*) AS count FROM "${name}"`).get() as {
      count: number
    }
    count += rowCount.count

    if (
      count > 250_000 ||
      (['connection', 'access_group'].includes(name) && rowCount.count > 2000)
    ) {
      throw restoreFailure()
    }

    for (const column of columns) {
      const clientGrants =
        name === 'user_client_authorization' && column.name === 'connection_grants'
      // SQL names come exclusively from the already matched release schema.
      const size = database
        .prepare(
          `SELECT coalesce(max(length(CAST("${column.name}" AS BLOB))), 0) AS maximum, coalesce(sum(length(CAST("${column.name}" AS BLOB))), 0) AS total FROM "${name}"`,
        )
        .get() as { maximum: number; total: number }
      const maximum =
        name === 'restore_state' && column.name === 'value'
          ? maxRestoreReportBytes
          : name === 'catalog_state'
            ? 20 * 1024 * 1024
            : ['connection_update', 'restore_history'].includes(name)
              ? 16 * 1024 * 1024
              : name === 'connection' && column.name === 'openapi_document'
                ? 4 * 1024 * 1024
                : name === 'connection_tool' && column.name === 'definition'
                  ? 4 * 1024 * 1024
                  : clientGrants
                    ? maxSqliteClientGrantBytes
                    : 512 * 1024
      total += size.total

      if (size.maximum > maximum || total > 256 * 1024 * 1024) {
        throw restoreFailure()
      }

      const values = database
        .prepare(
          `SELECT "${column.name}" AS value, CAST("${column.name}" AS BLOB) AS bytes, typeof("${column.name}") AS storage FROM "${name}"`,
        )
        .iterate()
      for (const entry of values) {
        const { value, bytes, storage } = entry as {
          value: unknown
          bytes: Buffer | null
          storage: string
        }

        if (value === null) {
          if (column.notnull) {
            throw restoreFailure()
          }

          continue
        }

        if (column.type.toLowerCase() === 'integer' || column.type.toLowerCase() === 'numeric') {
          if (
            typeof value !== 'number' ||
            !Number.isSafeInteger(value) ||
            value < 0 ||
            (column.name.endsWith('_at') && value > 8_640_000_000_000_000)
          ) {
            throw restoreFailure()
          }

          if (
            /generation|revision/.test(column.name) &&
            (value === Number.MAX_SAFE_INTEGER ||
              (value < 1 &&
                !(
                  ['operator_setup_proof', 'operator_setup_continuation'].includes(name) &&
                  column.name === 'generation'
                ) &&
                !(name === 'upstream_oauth_attempt' && column.name === 'owner_generation')))
          ) {
            throw restoreFailure()
          }
        } else {
          if (
            storage !== 'text' ||
            typeof value !== 'string' ||
            !bytes ||
            new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) !== value ||
            /[\uD800-\uDFFF]/u.test(value)
          ) {
            throw restoreFailure()
          }

          if (clientGrants) {
            if (!restoredClientConnectionGrantsSchema.safeParse(restoreJson(bytes)).success) {
              throw restoreFailure()
            }
          } else if (
            (name === 'connection' &&
              [
                'security_selections',
                'oauth_binding',
                'credential_scopes',
                'workspace_credential_provenance',
              ].includes(column.name)) ||
            (name === 'connection_catalog' && column.name === 'snapshot') ||
            (['bot_connection_grant', 'member_connection_grant'].includes(name) &&
              column.name === 'selections') ||
            (name === 'collaborative_invitation' && column.name === 'initial_grants') ||
            (['catalog_state', 'restore_state', 'restore_history'].includes(name) &&
              column.name === 'value')
          ) {
            restoreJson(bytes)
          }
        }

        if (
          [
            'available',
            'blocked',
            'may_have_executed',
            'email_verified',
            'oauth_refresh_pending',
            'allow_plaintext_credentials',
            'workspace_credential_paused',
            'public_signup',
            'auto_include_shared_workspaces',
            'enabled',
          ].includes(column.name) &&
          value !== 0 &&
          value !== 1
        ) {
          throw restoreFailure()
        }
      }
    }
  }
}
export async function validateRestoreDomain(database: Database.Database) {
  const db = drizzle(database)
  const identities = db.select().from(installation).all()
  const identity = identities[0]

  if (identities.length !== 1 || identity?.singleton !== 1) {
    throw restoreFailure()
  }

  for (const attempt of db.select().from(ownerAttempt).all()) {
    z.uuid().parse(attempt.id)
    z.enum(['setup', 'password']).parse(attempt.purpose)
    z.string().min(1).max(512).parse(attempt.peer)
  }
  for (const attempt of db.select().from(consumerAttempt).all()) {
    z.uuid().parse(attempt.id)
    z.enum(['enroll', 'register', 'authorize', 'token', 'revoke', 'tool-call']).parse(
      attempt.purpose,
    )
    z.string().min(1).max(512).parse(attempt.peer)
    z.uuid().nullable().parse(attempt.groupId)
  }
  for (const outcome of db.select().from(toolCallOutcome).all()) {
    activityItemSchema.parse(outcome)
  }

  if ((database.prepare('SELECT count(*) FROM verification').pluck().get() as number) !== 0) {
    throw restoreFailure('BACKUP_INCOMPATIBLE')
  }

  const groups = db.select().from(accessGroup).all()
  for (const group of groups) {
    z.uuid().parse(group.id)
    z.string().min(1).max(100).parse(group.name)
  }
  for (const grant of db.select().from(accessGroupGrant).all()) {
    z.enum(['all', 'selected', 'read-only']).parse(grant.mode)
  }
  const savedOwners = db.select().from(owner).all()
  const users = db.select().from(user).all()
  const accounts = db.select().from(account).all()

  if (
    savedOwners.length > 1 ||
    users.length !== savedOwners.length ||
    accounts.length !== savedOwners.length ||
    (savedOwners[0] &&
      (savedOwners[0].singleton !== 1 ||
        savedOwners[0].userId !== users[0]?.id ||
        accounts[0]?.userId !== users[0]?.id))
  ) {
    throw restoreFailure()
  }

  for (const saved of users) {
    ownerIdentifierSchema.parse(saved.email)

    if (saved.email !== saved.email.trim().toLowerCase() || saved.image !== null) {
      throw restoreFailure('BACKUP_INCOMPATIBLE')
    }
  }
  const connections = db.select().from(connection).all()
  for (const saved of connections) {
    z.uuid().parse(saved.id)
    const settings = validateRestoreConnectionSettings(saved)

    if (!saved.workspaceId && saved.shortcutName !== deriveConnectionShortcutName(saved.name)) {
      throw restoreFailure()
    }

    z.enum(['ready', 'reauth-required']).parse(saved.credentialStatus)

    if (saved.credentialType === 'none' && saved.encryptedCredential !== null) {
      throw restoreFailure()
    }

    if (saved.oauthBinding) {
      z.strictObject({
        issuer: z.url().max(2048),
        appId: z.string().min(1).max(128),
        resource: z.string().max(2048),
      }).parse(saved.oauthBinding)
    }
    if (saved.openapiDocument !== null) {
      if (saved.adapter !== 'openapi') {
        throw restoreFailure()
      }

      parse(saved.openapiDocument)
      await prepareOpenapi(
        saved.openapiDocument,
        settings,
        saved.targetRevision,
        AbortSignal.timeout(1000),
      )
    }
    const tools = db
      .select()
      .from(connectionTool)
      .where(eq(connectionTool.connectionId, saved.id))
      .all()
    const names = new Set<string>()
    const credentialHeader =
      saved.credentialType === 'bearer' || saved.credentialType === 'oauth'
        ? 'authorization'
        : saved.headerName
    let definitions: unknown[] = []
    let definitionBytes = 0

    for (const tool of tools) {
      z.uuid().parse(tool.id)
      z.string().min(1).max(4096).parse(tool.name)
      z.enum(['unknown', 'read-only', 'mutating']).parse(tool.ownerClassification)

      if (names.has(tool.name)) {
        throw restoreFailure()
      }

      names.add(tool.name)

      if (
        tool.credentialId !== null &&
        !saved.credentialScopes.some((scope) => scope.id === tool.credentialId)
      ) {
        throw restoreFailure()
      }

      fingerprint.parse(tool.fingerprint)
      fingerprint.parse(tool.classificationFingerprint)

      if (
        tool.classificationObservationRevision !== null &&
        tool.classificationObservationRevision > tool.observationRevision
      ) {
        throw restoreFailure()
      }

      if (tool.definition !== null) {
        const definition = z
          .object({
            name: z.string(),
            inputSchema: z.record(z.string(), z.unknown()),
          })
          .passthrough()
          .parse(parse(tool.definition))

        if (definition.name !== tool.name) {
          throw restoreFailure()
        }

        if (
          tool.available &&
          tool.fingerprint !==
            scopeFingerprint(
              `sha256:${createHash('sha256')
                .update(
                  canonical({
                    version: 1,
                    adapter: saved.adapter,
                    tool: definition,
                    targetRevision: saved.targetRevision,
                  }),
                )
                .digest('hex')}`,
              tool.credentialId
                ? saved.credentialScopes.find((scope) => scope.id === tool.credentialId)
                : undefined,
            )
        ) {
          throw restoreFailure()
        }

        const bytes = Buffer.byteLength(tool.definition)
        if (
          definitions.length &&
          (definitions.length === 128 || definitionBytes + bytes > 256 * 1024)
        ) {
          await validateRestoredToolBatch(definitions, saved.targetRevision, credentialHeader)
          definitions = []
          definitionBytes = 0
        }

        definitions.push(definition)
        definitionBytes += bytes
      } else if (tool.available) {
        throw restoreFailure()
      }
    }

    if (definitions.length) {
      await validateRestoredToolBatch(definitions, saved.targetRevision, credentialHeader)
    }
  }
  for (const policy of db.select().from(toolPolicy).all()) {
    fingerprint.parse(policy.selectedFingerprint)

    if ((policy.selectedFingerprint === null) !== (policy.selectedRevision === null)) {
      throw restoreFailure()
    }
  }
  for (const enrollment of db.select().from(consumerEnrollment).all()) {
    const group = groups.find((entry) => entry.id === enrollment.groupId)

    if (
      !group ||
      group.generation !== enrollment.generation ||
      enrollment.epoch !== identity.authorityEpoch ||
      !/^[a-f0-9]{64}$/.test(enrollment.digest)
    ) {
      throw restoreFailure()
    }
  }
  for (const authorization of db.select().from(clientAuthorization).all()) {
    z.string()
      .regex(/^[a-f0-9]{64}$/)
      .parse(authorization.epoch)
    const group = groups.find((entry) => entry.id === authorization.groupId)

    if (
      authorization.expiresAt <= authorization.createdAt ||
      (group &&
        authorization.epoch === identity.authorityEpoch &&
        authorization.generation > group.generation) ||
      !new URL(authorization.resource).pathname.endsWith(`/mcp/${authorization.groupId}`)
    ) {
      throw restoreFailure()
    }
  }
  for (const attempt of db.select().from(upstreamOAuthAttempt).all()) {
    z.enum(['pending', 'consumed', 'staged', 'cancelled']).parse(attempt.status)

    if (
      !/^[a-f0-9]{64}$/.test(attempt.authorityEpoch) ||
      attempt.connectionRevision < 1 ||
      attempt.setupGeneration < 1
    ) {
      throw restoreFailure()
    }
  }
  for (const registration of db.select().from(upstreamOAuthApp).all()) {
    z.literal('slack-web-api').parse(registration.appId)
    slackAppRegistrationSchema.parse({
      clientId: registration.clientId,
      revision: registration.revision,
    })
  }
  for (const setup of db.select().from(upstreamOAuthSetup).all()) {
    if (
      !connections.some((saved) => {
        return saved.id === setup.connectionId && saved.credentialType === 'oauth'
      })
    ) {
      throw restoreFailure()
    }
  }
  // Required snapshots must give compatibility guidance before a matching
  // cached definition can fail its ordinary strict catalog shape validation.
  for (const saved of db.select().from(connectionCatalog).all()) {
    validateRestorePin(saved.snapshot)
  }
  for (const saved of db.select().from(catalogState).all()) {
    const state = restoreCatalogStateSchema.parse(
      parse(
        database
          .prepare('SELECT value FROM catalog_state WHERE singleton = ?')
          .pluck()
          .get(saved.singleton) as string,
      ),
    )

    if (
      saved.singleton !== 1 ||
      Object.keys(state.histories).length > 100 ||
      Object.keys(state.local).length + Object.keys(state.bundled).length > 2000
    ) {
      throw restoreFailure()
    }

    if (state.source) {
      pinnedKeys(state.source.publicKeys)

      if (!Object.hasOwn(state.histories, state.source.catalogId)) {
        throw restoreFailure()
      }
    }
    for (const collection of [
      state.local,
      state.bundled,
      ...Object.values(state.histories).map((entry) => entry.providers),
    ]) {
      for (const [id, candidate] of Object.entries(collection)) {
        if (candidate.providerId !== id) {
          throw restoreFailure()
        }

        if (candidate.definitionJson === '') {
          if (
            candidate.status !== 'withdrawn' ||
            candidate.definition !== null ||
            candidate.digest !==
              digest(
                canonical([
                  'patchbay.provider-tombstone.v1',
                  {
                    providerId: id,
                    revision: candidate.revision,
                    reason: candidate.reason,
                  },
                ]),
              )
          ) {
            throw restoreFailure()
          }

          continue
        }

        const definition = parse(candidate.definitionJson)

        if (
          candidate.providerId !== id ||
          candidate.digest !== digest(canonical(['patchbay.provider-definition.v1', definition])) ||
          canonical(definition) !== candidate.definitionJson ||
          (candidate.definition !== null &&
            canonical(candidate.definition) !==
              canonical(providerDefinitionSchema.parse(definition)))
        ) {
          throw restoreFailure()
        }
      }
    }
  }
  for (const saved of db.select().from(restoreState).all()) {
    if (saved.singleton !== 1) {
      throw restoreFailure()
    }

    restoreReportSchema.parse(saved.value)
  }
  for (const saved of db.select().from(restoreHistory).all()) {
    z.uuid().parse(saved.id)
    z.enum([
      'session',
      'management_credential',
      'owner_bootstrap',
      'consumer_enrollment',
      'connection_update',
      'upstream_oauth_attempt',
      'owner-password',
      'consumer_record',
      ...Object.keys(collaborativeResetTables),
    ]).parse(saved.category)
    z.record(z.string(), z.unknown()).parse(parse(saved.value))
  }
  validateRestoreCollaborative(database)
}
