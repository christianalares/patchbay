import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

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
