import type {
  BundledOAuthBinding,
  RestoreReport,
  SkillAccess,
  workspaceInvitationGrantsSchema,
} from '@patchbay/contracts'
import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

import type { ClientConnectionGrants } from './client-connection-grants.js'
export type WorkspaceCredentialProvenance = {
  connectionId: string
  scopeId: string | null
  generation: number
  memberId: string
  userId: string
  provider: { issuer?: string; resource?: string; subject?: string }
} & (
  | { authority: 'member' }
  | {
      authority: 'team'
      attestation: { endpoint: string; resource: string; independent: true }
    }
)
export type SavedCredentialScope = {
  id: string
  label: string
  credentialType: 'bearer' | 'header'
  headerName: string | null
  encryptedCredential: string
  credentialGeneration: number
  credentialRevision: number
  credentialStatus: 'ready' | 'reauth-required'
  provenance?: WorkspaceCredentialProvenance
}

export const installation = pgTable(
  'installation',
  {
    singleton: integer().primaryKey().default(1),
    installationId: text('installation_id').notNull().unique(),
    createdAt: text('created_at').notNull(),
    keyVerifier: text('key_verifier').notNull(),
    authorityEpoch: text('authority_epoch').notNull(),
    recoveryOrigin: text('recovery_origin'),
  },
  (table) => {
    return [check('one_installation', sql`${table.singleton} = 1`)]
  },
)

export const ownerAttempt = pgTable(
  'owner_attempt',
  {
    id: text().primaryKey(),
    purpose: text().notNull(),
    peer: text().notNull(),
    attemptedAt: bigint('attempted_at', { mode: 'number' }).notNull(),
  },
  (table) => {
    return [index('owner_attempt_window').on(table.purpose, table.attemptedAt)]
  },
)

export const collaborativeUser = pgTable('collaborative_user', {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean('email_verified').notNull(),
  image: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
})

export const collaborativeAccount = pgTable(
  'collaborative_account',
  {
    id: text().primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => collaborativeUser.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text(),
    password: text(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => {
    return [
      uniqueIndex('collaborative_provider_identity').on(table.providerId, table.accountId),
      index('collaborative_account_user').on(table.userId),
    ]
  },
)

export const collaborativeVerification = pgTable(
  'collaborative_verification',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('collaborative_verification_identifier').on(table.identifier)],
)

export const collaborativeMode = pgTable(
  'collaborative_mode',
  {
    singleton: integer().primaryKey().default(1),
    publicSignup: boolean('public_signup').notNull().default(false),
  },
  (table) => [check('one_collaborative_mode', sql`${table.singleton} = 1`)],
)

export const installationOperator = pgTable(
  'installation_operator',
  {
    singleton: integer().primaryKey().default(1),
    userId: text('user_id')
      .notNull()
      .references(() => collaborativeUser.id),
    generation: integer().notNull(),
  },
  (table) => [check('one_installation_operator', sql`${table.singleton} = 1`)],
)

export const operatorSetupProof = pgTable(
  'operator_setup_proof',
  {
    singleton: integer().primaryKey().default(1),
    digest: text().notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
    generation: integer().notNull(),
  },
  (table) => [check('one_operator_setup_proof', sql`${table.singleton} = 1`)],
)

export const operatorSetupContinuation = pgTable('operator_setup_continuation', {
  id: text().primaryKey(),
  browserDigest: text('browser_digest').notNull().unique(),
  proofDigest: text('proof_digest').notNull(),
  generation: integer().notNull(),
})

export const collaborativeSession = pgTable(
  'collaborative_session',
  {
    id: text().primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    token: text().notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => collaborativeUser.id, { onDelete: 'cascade' }),
    setupContinuationId: text('setup_continuation_id').references(
      () => operatorSetupContinuation.id,
      { onDelete: 'set null' },
    ),
    activeOrganizationId: text('active_organization_id'),
  },
  (table) => [index('collaborative_session_user').on(table.userId)],
)

export const collaborativeOrganization = pgTable('collaborative_organization', {
  id: text().primaryKey(),
  name: text().notNull(),
  slug: text().notNull().unique(),
  logo: text(),
  metadata: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
})

export const workspace = pgTable(
  'workspace',
  {
    id: text().primaryKey(),
    personalOwnerId: text('personal_owner_id')
      .unique()
      .references(() => collaborativeUser.id),
    organizationId: text('organization_id')
      .unique()
      .references(() => collaborativeOrganization.id),
    shortcutPrefix: text('shortcut_prefix'),
    skillLocalSyncPrefix: text('skill_local_sync_prefix'),
  },
  (table) => {
    return [
      check(
        'workspace_owner_kind',
        sql`(${table.personalOwnerId} IS NULL) != (${table.organizationId} IS NULL)`,
      ),
      check(
        'workspace_skill_local_sync_prefix',
        sql`${table.skillLocalSyncPrefix} IS NULL OR (${table.personalOwnerId} IS NOT NULL AND char_length(${table.skillLocalSyncPrefix}) <= 24 AND ${table.skillLocalSyncPrefix} COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')`,
      ),
    ]
  },
)

export const collaborativeMember = pgTable(
  'collaborative_member',
  {
    id: text().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => collaborativeOrganization.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => collaborativeUser.id, { onDelete: 'cascade' }),
    role: text({ enum: ['owner', 'admin', 'member'] }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => {
    return [
      uniqueIndex('collaborative_organization_member').on(table.organizationId, table.userId),
      index('collaborative_member_user').on(table.userId),
      check('collaborative_member_role', sql`${table.role} IN ('owner', 'admin', 'member')`),
    ]
  },
)

export const userClientAuthorization = pgTable(
  'user_client_authorization',
  {
    id: text().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => collaborativeUser.id, { onDelete: 'cascade' }),
    clientId: text('client_id').notNull(),
    resource: text().notNull(),
    epoch: text().notNull(),
    label: text().notNull(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
    revokedAt: bigint('revoked_at', { mode: 'number' }),
    dismissedAt: bigint('dismissed_at', { mode: 'number' }),
    connectionGrants: jsonb('connection_grants').$type<ClientConnectionGrants>(),
    allowedWorkspaceIds: text('allowed_workspace_ids').array(),
    autoIncludeSharedWorkspaces: boolean('auto_include_shared_workspaces').notNull().default(true),
  },
  (table) => [index('user_client_authorization_user').on(table.userId)],
)

export const userClientWorkspaceAccess = pgTable(
  'user_client_workspace_access',
  {
    authorizationId: text('authorization_id')
      .notNull()
      .references(() => userClientAuthorization.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    enabled: boolean().notNull(),
  },
  (table) => [primaryKey({ columns: [table.authorizationId, table.workspaceId] })],
)

export const personalSkill = pgTable(
  'personal_skill',
  {
    id: uuid().primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    description: text().notNull(),
    revision: integer().notNull(),
    enabled: boolean().notNull(),
    files: jsonb().$type<Array<{ path: string; content: string }>>().notNull(),
  },
  (table) => [
    uniqueIndex('personal_skill_enabled_name')
      .on(table.workspaceId, table.name)
      .where(sql`${table.enabled}`),
    index('personal_skill_catalog').on(table.workspaceId, table.enabled, table.id),
    check('personal_skill_revision', sql`${table.revision} > 0`),
  ],
)

export const userClientSkillAccess = pgTable(
  'user_client_skill_access',
  {
    authorizationId: text('authorization_id')
      .notNull()
      .references(() => userClientAuthorization.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    access: text({ enum: ['read', 'write'] })
      .$type<Exclude<SkillAccess, 'none'>>()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.authorizationId, table.workspaceId] }),
    check('user_client_skill_access_level', sql`${table.access} IN ('read', 'write')`),
  ],
)

export const connection = pgTable(
  'connection',
  {
    adapter: text().notNull().default('remote-mcp'),
    securityScheme: text('security_scheme').notNull().default(''),
    securitySelections: jsonb('security_selections')
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    openapiDocument: text('openapi_document'),
    id: text().primaryKey(),
    workspaceId: text('workspace_id').references(() => workspace.id),
    name: text().notNull(),
    shortcutName: text('shortcut_name').notNull(),
    providerName: text('provider_name').notNull(),
    endpoint: text().notNull(),
    network: text().notNull(),
    allowPlaintextCredentials: boolean('allow_plaintext_credentials').notNull(),
    protocolVersion: text('protocol_version').notNull(),
    credentialType: text('credential_type').notNull(),
    credentialStatus: text('credential_status').notNull().default('ready'),
    headerName: text('header_name'),
    encryptedCredential: text('encrypted_credential'),
    workspaceCredentialProvenance: jsonb(
      'workspace_credential_provenance',
    ).$type<WorkspaceCredentialProvenance>(),
    workspaceCredentialPaused: boolean('workspace_credential_paused').notNull().default(false),
    credentialGeneration: integer('credential_generation').notNull().default(1),
    credentialRevision: integer('credential_revision').notNull().default(1),
    oauthRefreshPending: boolean('oauth_refresh_pending').notNull().default(false),
    oauthBinding: jsonb('oauth_binding').$type<BundledOAuthBinding>(),
    revision: integer().notNull().default(1),
    targetRevision: integer('target_revision').notNull().default(1),
    sourceIdentity: text('source_identity'),
    credentialScopes: jsonb('credential_scopes')
      .$type<SavedCredentialScope[]>()
      .notNull()
      .default([]),
  },
  (table) => {
    return [
      check(
        'connection_openapi_document_matches_adapter',
        sql`(${table.adapter} = 'openapi') = (${table.openapiDocument} is not null)`,
      ),
      uniqueIndex('connection_shortcut_name_unique')
        .on(table.shortcutName)
        .where(sql`${table.workspaceId} is null`),
      uniqueIndex('workspace_connection_shortcut_name_unique')
        .on(table.workspaceId, table.shortcutName)
        .where(sql`${table.workspaceId} is not null`),
      uniqueIndex('shared_connection_shortcut_name_unique')
        .on(table.shortcutName)
        .where(
          sql`${table.workspaceId} is not null and ${table.shortcutName} not like 'pbc-personal-%'`,
        ),
    ]
  },
)

export const upstreamOauthAttempt = pgTable('upstream_oauth_attempt', {
  id: text().primaryKey(),
  connectionId: text('connection_id')
    .notNull()
    .references(() => connection.id, { onDelete: 'cascade' }),
  connectionRevision: integer('connection_revision').notNull(),
  userId: text('user_id').notNull(),
  sessionId: text('session_id').notNull(),
  epoch: text().notNull(),
  status: text().$type<'pending' | 'consumed' | 'staged'>().notNull(),
  stateDigest: text('state_digest').notNull().unique(),
  flowDigest: text('flow_digest').notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  encrypted: text().notNull(),
})

export const connectionTool = pgTable('connection_tool', {
  credentialId: text('credential_id'),
  id: text().primaryKey(),
  connectionId: text('connection_id')
    .notNull()
    .references(() => connection.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  available: boolean().notNull(),
  fingerprint: text(),
  reason: text(),
  definition: text(),
  observationRevision: integer('observation_revision').notNull().default(1),
  ownerClassification: text('owner_classification', {
    enum: ['unknown', 'read-only', 'mutating'],
  })
    .notNull()
    .default('unknown'),
  classificationFingerprint: text('classification_fingerprint'),
  classificationObservationRevision: integer('classification_observation_revision'),
  classificationRevision: integer('classification_revision').notNull().default(1),
})

export const memberConnectionGrant = pgTable(
  'member_connection_grant',
  {
    memberId: text('member_id')
      .notNull()
      .references(() => collaborativeMember.id, { onDelete: 'cascade' }),
    connectionId: text('connection_id')
      .notNull()
      .references(() => connection.id, { onDelete: 'cascade' }),
    mode: text({ enum: ['all', 'selected', 'read-only'] }).notNull(),
    revision: text().notNull(),
    selections: jsonb()
      .$type<Record<string, { selectedFingerprint: string; selectedRevision: number }>>()
      .notNull(),
  },
  (table) => {
    return [
      primaryKey({ columns: [table.memberId, table.connectionId] }),
      index('member_connection_grant_connection').on(table.connectionId),
      check('member_connection_grant_mode', sql`${table.mode} IN ('all', 'selected', 'read-only')`),
    ]
  },
)

export const consumerRecord = pgTable(
  'consumer_record',
  {
    id: text().primaryKey(),
    model: text().notNull(),
    payload: text().notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' }),
    consumedAt: bigint('consumed_at', { mode: 'number' }),
    grantId: text('grant_id'),
    uid: text(),
  },
  (table) => {
    return [
      index('consumer_record_grant').on(table.grantId),
      index('consumer_record_uid').on(table.model, table.uid),
    ]
  },
)

export const consumerAttempt = pgTable(
  'consumer_attempt',
  {
    id: text().primaryKey(),
    purpose: text().notNull(),
    peer: text().notNull(),
    groupId: text('group_id'),
    attemptedAt: bigint('attempted_at', { mode: 'number' }).notNull(),
  },
  (table) => {
    return [index('consumer_attempt_window').on(table.purpose, table.attemptedAt)]
  },
)

export const restoreState = pgTable(
  'restore_state',
  {
    singleton: integer().primaryKey().default(1),
    value: jsonb().$type<RestoreReport>().notNull(),
  },
  (table) => [check('one_restore_state', sql`${table.singleton} = 1`)],
)

export const restoreHistory = pgTable('restore_history', {
  id: text().primaryKey(),
  category: text().notNull(),
  restoredAt: bigint('restored_at', { mode: 'number' }).notNull(),
  epoch: text().notNull(),
  value: jsonb().$type<Record<string, unknown>>().notNull(),
})

export const accountInvitation = pgTable('account_invitation', {
  id: text().primaryKey(),
  email: text().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
})

export const collaborativeInvitation = pgTable(
  'collaborative_invitation',
  {
    id: text().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => collaborativeOrganization.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    role: text(),
    status: text().notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    inviterId: text('inviter_id')
      .notNull()
      .references(() => collaborativeUser.id, { onDelete: 'cascade' }),
    initialGrants: jsonb('initial_grants')
      .$type<typeof workspaceInvitationGrantsSchema._output>()
      .notNull()
      .default([]),
  },
  (table) => {
    return [
      index('collaborative_invitation_organization').on(table.organizationId),
      index('collaborative_invitation_email').on(table.email),
    ]
  },
)

export const workspaceInvitationConsent = pgTable('workspace_invitation_consent', {
  id: text().primaryKey(),
  sessionId: text('session_id')
    .notNull()
    .unique()
    .references(() => collaborativeSession.id, { onDelete: 'cascade' }),
  invitationId: text('invitation_id')
    .notNull()
    .references(() => collaborativeInvitation.id, { onDelete: 'cascade' }),
  workspaceId: text('workspace_id')
    .notNull()
    .references(() => workspace.id, { onDelete: 'cascade' }),
  githubAccountId: text('github_account_id').notNull(),
  email: text().notNull(),
  role: text({ enum: ['owner', 'admin', 'member'] }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
})
