import {
  bundledOAuthBindingSchema,
  catalogDigestSchema,
  clientWorkspaceIdsSchema,
  connectionSettingsSchema,
  restoredGrantSelectionsSchema,
  restoreReportSchema,
  skillBundleByteLimit,
  skillBundleFileLimit,
  skillDescriptionSchema,
  skillLocalSyncPrefixSchema,
  skillNameSchema,
  workspaceCreateSchema,
  workspaceInvitationGrantsSchema,
  workspaceShortcutPrefixEditSchema,
} from '@patchbay/contracts'
import { getTableColumns, getTableName } from 'drizzle-orm'
import type { PgTable } from 'drizzle-orm/pg-core'
import { z } from 'zod'
import { restoredClientConnectionGrantsSchema } from './client-connection-grants.js'
import { bot, botConnectionGrant, botToken } from './legacy-postgres-bots.js'
import * as schema from './postgres-schema.js'
import { collaborativeResetTables } from './restore-collaborative.js'
import { restoreFailure } from './restore-format.js'
import {
  camelRestoreRecord,
  restoredConsumerRecordSchema,
  restoredCredentialProvenanceSchema,
} from './restore-records.js'
import { legacyBotName, legacyBotTokenSuffix } from './retired-bot-recovery.js'

const id = z.string().min(1).max(128)
const text = z.string().max(4096)
const epoch = z.string().regex(/^[a-f0-9]{64}$/)
const time = z.int().nonnegative().max(8_640_000_000_000_000)
const timestamp = z.iso
  .datetime({ offset: true })
  .refine((value) => Number.isFinite(Date.parse(value)))
const dateFields = { createdAt: timestamp, updatedAt: timestamp }
const revision = z.int().positive().max(2_147_483_646)
const role = z.enum(['owner', 'admin', 'member'])
const accountId = z
  .string()
  .regex(/^[1-9][0-9]{0,15}$/)
  .refine((value) => Number.isSafeInteger(Number(value)))
const reset = collaborativeResetTables

function records<S extends z.ZodType>(table: PgTable, recordSchema: S) {
  const columns = new Set(Object.values(getTableColumns(table)).map((column) => column.name))
  const values = z.record(z.string(), z.unknown())

  return {
    name: getTableName(table),
    parse(value: unknown, absentNullableColumns: string[] = []) {
      const raw = values.parse(value)
      for (const column of absentNullableColumns) {
        if (Object.hasOwn(raw, column)) {
          throw restoreFailure()
        }
        raw[column] = null
      }
      const names = Object.keys(raw)
      if (names.length !== columns.size || names.some((name) => !columns.has(name))) {
        throw restoreFailure()
      }

      return { raw, row: recordSchema.parse(camelRestoreRecord(raw)) }
    },
  }
}

export const retiredPostgresRecords = {
  installation_operator: records(schema.installationOperator, reset.installation_operator),
  operator_setup_proof: records(schema.operatorSetupProof, reset.operator_setup_proof),
  operator_setup_continuation: records(
    schema.operatorSetupContinuation,
    reset.operator_setup_continuation,
  ),
  collaborative_session: records(
    schema.collaborativeSession,
    reset.collaborative_session.extend({
      expiresAt: timestamp,
      ...dateFields,
    }),
  ),
  collaborative_verification: records(
    schema.collaborativeVerification,
    reset.collaborative_verification.extend({
      expiresAt: timestamp,
      ...dateFields,
    }),
  ),
  account_invitation: records(
    schema.accountInvitation,
    reset.account_invitation.extend({
      createdAt: timestamp,
      expiresAt: timestamp,
      usedAt: timestamp.nullable(),
      revokedAt: timestamp.nullable(),
    }),
  ),
  collaborative_invitation: records(
    schema.collaborativeInvitation,
    z.strictObject({
      id: z.uuid(),
      organizationId: id,
      email: z.union([z.literal(''), z.email().max(320)]),
      role,
      status: z.enum(['pending', 'accepted', 'canceled']),
      expiresAt: timestamp,
      createdAt: timestamp,
      inviterId: id,
      initialGrants: workspaceInvitationGrantsSchema,
      usedAt: timestamp.nullable(),
    }),
  ),
  workspace_invitation_consent: records(
    schema.workspaceInvitationConsent,
    reset.workspace_invitation_consent.extend({ expiresAt: timestamp }),
  ),
  consumer_record: records(schema.consumerRecord, restoredConsumerRecordSchema),
}

export const postgresSnapshotRecords = {
  installation: records(
    schema.installation,
    z.strictObject({
      singleton: z.literal(1),
      installationId: z.uuid(),
      createdAt: z.iso.datetime(),
      keyVerifier: epoch,
      authorityEpoch: epoch,
      recoveryOrigin: z.string().max(2048).nullable(),
    }),
  ),
  collaborative_mode: records(
    schema.collaborativeMode,
    z.strictObject({
      singleton: z.literal(1),
      publicSignup: z.boolean(),
    }),
  ),
  collaborative_user: records(
    schema.collaborativeUser,
    z.strictObject({
      id,
      name: z.string().min(1).max(100),
      email: z
        .email()
        .max(320)
        .refine((email) => email === email.toLowerCase()),
      emailVerified: z.literal(true),
      image: z.null(),
      ...dateFields,
    }),
  ),
  collaborative_account: records(
    schema.collaborativeAccount,
    z.strictObject({
      id,
      accountId,
      providerId: z.literal('github'),
      userId: id,
      accessToken: z.null(),
      refreshToken: z.null(),
      idToken: z.null(),
      accessTokenExpiresAt: z.null(),
      refreshTokenExpiresAt: z.null(),
      scope: text.nullable(),
      password: z.null(),
      ...dateFields,
    }),
  ),
  collaborative_organization: records(
    schema.collaborativeOrganization,
    z.strictObject({
      id,
      name: workspaceCreateSchema.shape.name,
      slug: z.uuid(),
      logo: z.null(),
      metadata: z.null(),
      createdAt: timestamp,
    }),
  ),
  workspace: records(
    schema.workspace,
    z.strictObject({
      id: z.uuid(),
      personalOwnerId: id.nullable(),
      organizationId: id.nullable(),
      shortcutPrefix: workspaceShortcutPrefixEditSchema.shape.prefix.nullable(),
      skillLocalSyncPrefix: skillLocalSyncPrefixSchema,
    }),
  ),
  personal_skill: records(
    schema.personalSkill,
    z.strictObject({
      id: z.uuid(),
      workspaceId: z.uuid(),
      name: skillNameSchema,
      description: skillDescriptionSchema,
      revision,
      enabled: z.boolean(),
      files: z
        .array(
          z.strictObject({
            path: z.string().min(1).max(240),
            content: z.string().max(Math.ceil(skillBundleByteLimit / 3) * 4),
          }),
        )
        .min(1)
        .max(skillBundleFileLimit),
    }),
  ),
  collaborative_member: records(
    schema.collaborativeMember,
    z.strictObject({
      id,
      organizationId: id,
      userId: id,
      role,
      createdAt: timestamp,
    }),
  ),
  connection: records(
    schema.connection,
    z.strictObject({
      id: z.uuid(),
      workspaceId: z.uuid(),
      adapter: z.enum(['remote-mcp', 'openapi']),
      securityScheme: connectionSettingsSchema.shape.securityScheme.removeDefault(),
      securitySelections: connectionSettingsSchema.shape.securitySelections.removeDefault(),
      openapiDocument: z
        .string()
        .max(4 * 1024 * 1024)
        .nullable(),
      name: z.string().min(1).max(100),
      shortcutName: z.string().min(1).max(64),
      providerName: z.string().min(1).max(120),
      endpoint: z.url().max(2048),
      network: z.literal('public'),
      allowPlaintextCredentials: z.literal(false),
      protocolVersion: z.string().max(32),
      credentialType: z.enum(['none', 'bearer', 'header', 'oauth']),
      credentialStatus: z.enum(['ready', 'reauth-required']),
      headerName: z.string().max(64).nullable(),
      encryptedCredential: z.string().max(131072).nullable(),
      workspaceCredentialProvenance: restoredCredentialProvenanceSchema.nullable(),
      workspaceCredentialPaused: z.boolean(),
      credentialGeneration: revision,
      credentialRevision: revision,
      oauthRefreshPending: z.boolean(),
      oauthBinding: bundledOAuthBindingSchema.nullable(),
      revision,
      targetRevision: revision,
      sourceIdentity: z.null(),
      credentialScopes: z.tuple([]),
    }),
  ),
  connection_tool: records(
    schema.connectionTool,
    z.strictObject({
      credentialId: z.null(),
      id: z.uuid(),
      connectionId: z.uuid(),
      name: text.min(1),
      available: z.boolean(),
      fingerprint: catalogDigestSchema.nullable(),
      reason: text.nullable(),
      definition: z
        .string()
        .max(512 * 1024)
        .nullable(),
      observationRevision: revision,
      ownerClassification: z.enum(['unknown', 'read-only', 'mutating']),
      classificationFingerprint: catalogDigestSchema.nullable(),
      classificationObservationRevision: revision.nullable(),
      classificationRevision: revision,
    }),
  ),
  member_connection_grant: records(
    schema.memberConnectionGrant,
    z.strictObject({
      memberId: id,
      connectionId: z.uuid(),
      mode: z.enum(['all', 'selected', 'read-only']),
      revision: z.uuid(),
      selections: restoredGrantSelectionsSchema,
    }),
  ),
  bot: records(
    bot,
    z.strictObject({
      id: z.uuid(),
      workspaceId: z.uuid(),
      name: legacyBotName,
    }),
  ),
  bot_connection_grant: records(
    botConnectionGrant,
    z.strictObject({
      botId: z.uuid(),
      connectionId: z.uuid(),
      mode: z.enum(['all', 'selected', 'read-only']),
      revision: z.uuid(),
      selections: restoredGrantSelectionsSchema,
    }),
  ),
  bot_token: records(
    botToken,
    z.strictObject({
      id: z.uuid(),
      botId: z.uuid(),
      digest: epoch,
      suffix: legacyBotTokenSuffix.nullable(),
      authorityEpoch: epoch,
      name: legacyBotName,
      createdAt: time,
      expiresAt: time.nullable(),
      revokedAt: time.nullable(),
    }),
  ),
  user_client_authorization: records(
    schema.userClientAuthorization,
    z.strictObject({
      id: id,
      userId: id,
      clientId: id,
      resource: z.url().max(2048),
      epoch,
      label: z.string().min(1).max(120),
      createdAt: time,
      expiresAt: time,
      revokedAt: time.nullable(),
      dismissedAt: time.nullable(),
      connectionGrants: restoredClientConnectionGrantsSchema.nullable(),
      allowedWorkspaceIds: clientWorkspaceIdsSchema.nullable(),
      autoIncludeSharedWorkspaces: z.boolean(),
    }),
  ),
  user_client_workspace_access: records(
    schema.userClientWorkspaceAccess,
    z.strictObject({
      authorizationId: id,
      workspaceId: z.uuid(),
      enabled: z.boolean(),
    }),
  ),
  user_client_skill_access: records(
    schema.userClientSkillAccess,
    z.strictObject({
      authorizationId: id,
      workspaceId: z.uuid(),
      access: z.enum(['read', 'write']),
    }),
  ),
  owner_attempt: records(
    schema.ownerAttempt,
    z.strictObject({
      id: z.uuid(),
      purpose: z.literal('setup'),
      peer: text.min(1).max(512),
      attemptedAt: time,
    }),
  ),
  consumer_attempt: records(
    schema.consumerAttempt,
    z.strictObject({
      id: z.uuid(),
      purpose: z.enum(['register', 'authorize', 'token', 'revoke', 'tool-call']),
      peer: text.min(1).max(512),
      groupId: z.null(),
      attemptedAt: time,
    }),
  ),
  ...retiredPostgresRecords,
  restore_history: records(
    schema.restoreHistory,
    z.strictObject({
      id: z.uuid(),
      restoredAt: time,
      epoch,
      category: z.enum([
        ...Object.keys(retiredPostgresRecords),
      ] as (keyof typeof retiredPostgresRecords)[]),
      value: z.record(z.string(), z.unknown()),
    }),
  ),
  restore_state: records(
    schema.restoreState,
    z.strictObject({
      singleton: z.literal(1),
      value: restoreReportSchema,
    }),
  ),
}

export type PostgresSnapshotTable = keyof typeof postgresSnapshotRecords
export type PostgresSnapshotRow<Table extends PostgresSnapshotTable> = ReturnType<
  (typeof postgresSnapshotRecords)[Table]['parse']
>['row']
export type PostgresSnapshot = {
  [Table in PostgresSnapshotTable]: ReturnType<(typeof postgresSnapshotRecords)[Table]['parse']>[]
}
