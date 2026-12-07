import type { workspaceInvitationGrantsSchema } from '@patchbay/contracts'
import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import type { ClientConnectionGrants } from './client-connection-grants.js'

export const collaborativeUser = sqliteTable('collaborative_user', {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull(),
  image: text(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export const collaborativeAccount = sqliteTable(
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
    accessTokenExpiresAt: integer('access_token_expires_at', {
      mode: 'timestamp_ms',
    }),
    refreshTokenExpiresAt: integer('refresh_token_expires_at', {
      mode: 'timestamp_ms',
    }),
    scope: text(),
    password: text(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => {
    return [
      uniqueIndex('collaborative_provider_identity').on(table.providerId, table.accountId),
      index('collaborative_account_user').on(table.userId),
    ]
  },
)

export const collaborativeVerification = sqliteTable(
  'collaborative_verification',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('collaborative_verification_identifier').on(table.identifier)],
)

export const collaborativeMode = sqliteTable(
  'collaborative_mode',
  {
    singleton: integer().primaryKey().default(1),
    publicSignup: integer('public_signup', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [check('one_collaborative_mode', sql`${table.singleton} = 1`)],
)

export const installationOperator = sqliteTable(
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

export const operatorSetupProof = sqliteTable(
  'operator_setup_proof',
  {
    singleton: integer().primaryKey().default(1),
    digest: text().notNull(),
    expiresAt: integer('expires_at').notNull(),
    generation: integer().notNull(),
  },
  (table) => [check('one_operator_setup_proof', sql`${table.singleton} = 1`)],
)

export const operatorSetupContinuation = sqliteTable('operator_setup_continuation', {
  id: text().primaryKey(),
  browserDigest: text('browser_digest').notNull().unique(),
  proofDigest: text('proof_digest').notNull(),
  generation: integer().notNull(),
})

export const collaborativeSession = sqliteTable(
  'collaborative_session',
  {
    id: text().primaryKey(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    token: text().notNull().unique(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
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

export const collaborativeOrganization = sqliteTable('collaborative_organization', {
  id: text().primaryKey(),
  name: text().notNull(),
  slug: text().notNull().unique(),
  logo: text(),
  metadata: text(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
})

export const collaborativeMember = sqliteTable(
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
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => {
    return [
      uniqueIndex('collaborative_organization_member').on(table.organizationId, table.userId),
      index('collaborative_member_user').on(table.userId),
      check('collaborative_member_role', sql`${table.role} IN ('owner', 'admin', 'member')`),
    ]
  },
)

// Patchbay applies Organization invitations and membership in the same write.
export const accountInvitation = sqliteTable('account_invitation', {
  id: text().primaryKey(),
  email: text().notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  usedAt: integer('used_at', { mode: 'timestamp_ms' }),
  revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
})

export const collaborativeInvitation = sqliteTable(
  'collaborative_invitation',
  {
    id: text().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => collaborativeOrganization.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    role: text(),
    status: text().notNull(),
    usedAt: integer('used_at', { mode: 'timestamp_ms' }),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    inviterId: text('inviter_id')
      .notNull()
      .references(() => collaborativeUser.id, { onDelete: 'cascade' }),
    initialGrants: text('initial_grants', { mode: 'json' })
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

export const workspace = sqliteTable(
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
  },
  (table) => {
    return [
      check(
        'workspace_owner_kind',
        sql`(${table.personalOwnerId} IS NULL) != (${table.organizationId} IS NULL)`,
      ),
    ]
  },
)

export const workspaceInvitationConsent = sqliteTable('workspace_invitation_consent', {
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
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
})

export const userClientAuthorization = sqliteTable(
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
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    revokedAt: integer('revoked_at'),
    dismissedAt: integer('dismissed_at'),
    connectionGrants: text('connection_grants', { mode: 'json' }).$type<ClientConnectionGrants>(),
    autoIncludeSharedWorkspaces: integer('auto_include_shared_workspaces', {
      mode: 'boolean',
    })
      .notNull()
      .default(true),
  },
  (table) => [index('user_client_authorization_user').on(table.userId)],
)

export const userClientWorkspaceAccess = sqliteTable(
  'user_client_workspace_access',
  {
    authorizationId: text('authorization_id')
      .notNull()
      .references(() => userClientAuthorization.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    enabled: integer({ mode: 'boolean' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.authorizationId, table.workspaceId] })],
)
