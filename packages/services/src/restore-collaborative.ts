import {
  botCreateSchema,
  botTokenSuffixSchema,
  restoredGrantSelectionsSchema,
  restoreReportSchema,
  workspaceCreateSchema,
  workspaceInvitationGrantsSchema,
  workspaceShortcutPrefixEditSchema,
} from '@patchbay/contracts'
import type Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { z } from 'zod'
import { scopedShortcutName } from './connection-shortcut-name.js'
import { restoreFailure, restoreJson } from './restore-format.js'
import { camelRestoreRecord, restoredCredentialProvenanceSchema } from './restore-records.js'
import {
  accessGroup,
  accountInvitation,
  bot,
  botConnectionGrant,
  botToken,
  collaborativeAccount,
  collaborativeInvitation,
  collaborativeMember,
  collaborativeMode,
  collaborativeOrganization,
  collaborativeSession,
  collaborativeUser,
  collaborativeVerification,
  connection,
  connectionTool,
  installationOperator,
  memberConnectionGrant,
  operatorSetupContinuation,
  operatorSetupProof,
  owner,
  restoreHistory,
  restoreState,
  upstreamOAuthApp,
  upstreamOAuthAttempt,
  userClientAuthorization,
  userClientWorkspaceAccess,
  workspace,
  workspaceInvitationConsent,
} from './schema.js'
import { legacySignupInvitationId, signupInvitationIdentifier } from './signup-invitation.js'

const id = z.string().min(1).max(128)
const epoch = z.string().regex(/^[a-f0-9]{64}$/)
const time = z.int().nonnegative().max(8_640_000_000_000_000)
const date = z
  .date()
  .transform((value) => value.getTime())
  .pipe(time)
const role = z.enum(['owner', 'admin', 'member'])
const githubId = z
  .string()
  .regex(/^[1-9][0-9]{0,15}$/)
  .refine((value) => Number.isSafeInteger(Number(value)))
const email = z
  .email()
  .max(320)
  .refine((value) => value === value.toLowerCase())
const dated = { createdAt: time, updatedAt: time }
const session = z.strictObject({
  id,
  token: z.string().min(1).max(4096),
  ipAddress: z.literal('').nullable(),
  userAgent: z.string().max(4096).nullable(),
  userId: id,
  setupContinuationId: z.uuid().nullable(),
  activeOrganizationId: id.nullable(),
  expiresAt: time,
  ...dated,
})
const verification = z.strictObject({
  id,
  identifier: z.string().min(1).max(512),
  value: z.string().min(1).max(16_384),
  expiresAt: time,
  ...dated,
})
const proof = z.strictObject({
  singleton: z.literal(1),
  digest: epoch,
  expiresAt: time,
  generation: z.int().nonnegative(),
})
const continuation = z.strictObject({
  id: z.uuid(),
  browserDigest: epoch,
  proofDigest: epoch,
  generation: z.int().nonnegative(),
})
const invitationConsent = z.strictObject({
  id: z.uuid(),
  sessionId: id,
  invitationId: z.uuid(),
  workspaceId: z.uuid(),
  githubAccountId: githubId,
  email,
  role,
  expiresAt: time,
})
const operator = z.strictObject({
  singleton: z.literal(1),
  userId: id,
  generation: z.int().positive(),
})

const accountInvitationRecord = z.strictObject({
  id: z.uuid(),
  email: z.union([z.literal(''), email]),
  createdAt: time,
  expiresAt: time,
  usedAt: time.nullable(),
  revokedAt: time.nullable(),
})

export const collaborativeResetTables = {
  account_invitation: accountInvitationRecord,
  workspace_invitation_consent: invitationConsent,
  collaborative_session: session,
  collaborative_verification: verification,
  operator_setup_continuation: continuation,
  operator_setup_proof: proof,
  installation_operator: operator,
}

function validateVerification(input: z.output<typeof verification>) {
  if (input.identifier === signupInvitationIdentifier) {
    if (input.id !== legacySignupInvitationId(input.value)) {
      throw restoreFailure()
    }
    return
  }

  const state = z
    .strictObject({
      callbackURL: z.string().min(1).max(2048),
      codeVerifier: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
      errorURL: z.string().max(2048).optional(),
      newUserURL: z.string().max(2048).optional(),
      expiresAt: time,
      requestSignUp: z.boolean().optional(),
      serverContext: z
        .union([
          z.strictObject({ operatorSetup: z.uuid() }),
          z.strictObject({ workspaceInvitation: z.uuid() }),
          z.strictObject({ accountInvitation: z.uuid() }),
        ])
        .optional(),
      oauthState: z.string().regex(/^[A-Za-z0-9_-]{32}$/),
    })
    .parse(restoreJson(Buffer.from(input.value)))

  if (input.identifier !== `auth-state:${state.oauthState}`) {
    throw restoreFailure()
  }
}

export function validateRestoreCollaborative(database: Database.Database) {
  const db = drizzle(database)
  const mode = db.select().from(collaborativeMode).get()
  const restore = db.select().from(restoreState).get()
  const report = restore && restoreReportSchema.parse(restore.value)

  if (report && !!report.collaborative !== !!mode) {
    throw restoreFailure()
  }

  const connections = db.select().from(connection).all()
  const scoped = connections.filter((saved) => saved.workspaceId !== null)
  const attempts = db.select().from(upstreamOAuthAttempt).all()

  if (!mode) {
    for (const table of [
      ...Object.keys(collaborativeResetTables),
      'collaborative_user',
      'collaborative_account',
      'collaborative_organization',
      'collaborative_member',
      'collaborative_invitation',
      'workspace',
      'user_client_authorization',
      'user_client_workspace_access',
      'bot',
      'bot_token',
      'bot_connection_grant',
      'member_connection_grant',
    ]) {
      if (database.prepare(`SELECT 1 FROM "${table}" LIMIT 1`).get()) {
        throw restoreFailure()
      }
    }

    if (
      scoped.length ||
      attempts.some((attempt) => attempt.workspaceId) ||
      connections.some((saved) => {
        return (
          saved.workspaceCredentialPaused ||
          saved.workspaceCredentialProvenance ||
          saved.credentialScopes.some((scope) => scope.provenance)
        )
      })
    ) {
      throw restoreFailure()
    }

    return
  }

  if (
    scoped.length !== connections.length ||
    db.select().from(owner).get() ||
    db.select().from(accessGroup).get() ||
    db.select().from(upstreamOAuthApp).get()
  ) {
    throw restoreFailure()
  }

  const organizationSlugs = new Map<string, string>()
  for (const row of db.select().from(collaborativeOrganization).all()) {
    id.parse(row.id)
    workspaceCreateSchema.shape.name.parse(row.name)
    z.uuid().parse(row.slug)
    date.parse(row.createdAt)

    if (row.logo !== null || row.metadata !== null) {
      throw restoreFailure()
    }

    organizationSlugs.set(row.id, row.slug)
  }
  const workspaces = new Map(
    db
      .select()
      .from(workspace)
      .all()
      .map((saved) => [saved.id, saved]),
  )
  const personalOwners = new Set<string>()
  const sharedOrganizations = new Set<string>()
  for (const saved of workspaces.values()) {
    z.uuid().parse(saved.id)
    if (saved.organizationId) {
      if (
        organizationSlugs.get(saved.organizationId) !== saved.id ||
        workspaceShortcutPrefixEditSchema.shape.prefix.parse(saved.shortcutPrefix) !==
          saved.shortcutPrefix
      ) {
        throw restoreFailure()
      }

      sharedOrganizations.add(saved.organizationId)
    } else {
      if (!saved.personalOwnerId || saved.shortcutPrefix !== null) {
        throw restoreFailure()
      }

      personalOwners.add(saved.personalOwnerId)
    }
  }

  if (sharedOrganizations.size !== organizationSlugs.size) {
    throw restoreFailure()
  }

  const accounts = new Map<string, string>()
  for (const row of db.select().from(collaborativeAccount).all()) {
    id.parse(row.id)
    githubId.parse(row.accountId)
    z.literal('github').parse(row.providerId)
    z.string().max(4096).nullable().parse(row.scope)
    date.parse(row.createdAt)
    date.parse(row.updatedAt)

    if (
      row.accessToken !== null ||
      row.refreshToken !== null ||
      row.idToken !== null ||
      row.password !== null ||
      row.accessTokenExpiresAt !== null ||
      row.refreshTokenExpiresAt !== null ||
      accounts.has(row.userId)
    ) {
      throw restoreFailure()
    }

    accounts.set(row.userId, row.accountId)
  }
  for (const row of db.select().from(collaborativeUser).all()) {
    id.parse(row.id)
    z.string().min(1).max(100).parse(row.name)
    email.parse(row.email)
    date.parse(row.createdAt)
    date.parse(row.updatedAt)

    if (
      !row.emailVerified ||
      row.image !== null ||
      !accounts.has(row.id) ||
      !personalOwners.has(row.id)
    ) {
      throw restoreFailure()
    }
  }
  const members = new Map(
    db
      .select()
      .from(collaborativeMember)
      .all()
      .map((saved) => [saved.id, saved]),
  )
  const organizationsWithOwner = new Set<string>()
  for (const member of members.values()) {
    id.parse(member.id)
    date.parse(member.createdAt)
    if (member.role === 'owner') {
      organizationsWithOwner.add(member.organizationId)
    }
  }

  if (organizationsWithOwner.size !== sharedOrganizations.size) {
    throw restoreFailure()
  }

  const targets = new Map(connections.map((saved) => [saved.id, saved]))
  for (const saved of connections) {
    const ws = saved.workspaceId && workspaces.get(saved.workspaceId)

    if (
      !ws ||
      saved.shortcutName !== scopedShortcutName(saved.name, ws.shortcutPrefix ?? 'personal') ||
      saved.adapter === 'slack-browser'
    ) {
      throw restoreFailure()
    }

    const provenance = [
      {
        value: saved.workspaceCredentialProvenance,
        scopeId: null,
        generation: saved.credentialGeneration,
        configured: saved.encryptedCredential !== null,
      },
      ...saved.credentialScopes.map((scope) => {
        return {
          value: scope.provenance,
          scopeId: scope.id,
          generation: scope.credentialGeneration,
          configured: true,
        }
      }),
    ]
    for (const { value, scopeId, generation, configured } of provenance) {
      if (!value) {
        continue
      }

      restoredCredentialProvenanceSchema.parse(value)
      const member = members.get(value.memberId)

      if (
        !ws.organizationId ||
        !configured ||
        value.connectionId !== saved.id ||
        value.scopeId !== scopeId ||
        value.generation !== generation ||
        !accounts.has(value.userId) ||
        (member &&
          (member.userId !== value.userId || member.organizationId !== ws.organizationId)) ||
        (value.authority === 'team' &&
          (value.attestation.endpoint !== saved.endpoint || saved.credentialType === 'oauth'))
      ) {
        throw restoreFailure()
      }
    }
  }
  for (const attempt of attempts) {
    if (
      !attempt.workspaceId ||
      targets.get(attempt.connectionId)?.workspaceId !== attempt.workspaceId ||
      !accounts.has(attempt.ownerId)
    ) {
      throw restoreFailure()
    }
  }
  const tools = new Map(
    db
      .select({
        id: connectionTool.id,
        connectionId: connectionTool.connectionId,
        observationRevision: connectionTool.observationRevision,
      })
      .from(connectionTool)
      .all()
      .map((saved) => [saved.id, saved]),
  )
  const bots = new Map(
    db
      .select()
      .from(bot)
      .all()
      .map((saved) => [saved.id, saved]),
  )
  for (const saved of bots.values()) {
    z.uuid().parse(saved.id)

    if (botCreateSchema.shape.name.parse(saved.name) !== saved.name) {
      throw restoreFailure()
    }
  }
  for (const grant of [
    ...db.select().from(memberConnectionGrant).all(),
    ...db.select().from(botConnectionGrant).all(),
  ]) {
    z.uuid().parse(grant.revision)
    const workspaceId = targets.get(grant.connectionId)?.workspaceId

    if (
      !workspaceId ||
      ('botId' in grant
        ? bots.get(grant.botId)?.workspaceId !== workspaceId
        : workspaces.get(workspaceId)?.organizationId !==
          members.get(grant.memberId)?.organizationId)
    ) {
      throw restoreFailure()
    }

    for (const [toolId, selection] of Object.entries(
      restoredGrantSelectionsSchema.parse(grant.selections),
    )) {
      const tool = tools.get(toolId)

      if (
        !tool ||
        tool.connectionId !== grant.connectionId ||
        tool.observationRevision < selection.selectedRevision
      ) {
        throw restoreFailure()
      }
    }
  }
  for (const token of db.select().from(botToken).all()) {
    z.uuid().parse(token.id)
    epoch.parse(token.digest)
    epoch.parse(token.authorityEpoch)
    botTokenSuffixSchema.parse(token.suffix)

    if (
      !token.name.trim() ||
      token.name.length > 100 ||
      (token.expiresAt !== null && token.expiresAt <= token.createdAt)
    ) {
      throw restoreFailure()
    }
  }
  const clients = new Map<string, string>()
  for (const client of db.select().from(userClientAuthorization).all()) {
    z.string()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/)
      .parse(client.id)
    clients.set(client.id, client.userId)
    epoch.parse(client.epoch)
    z.string().min(1).max(2048).parse(client.clientId)
    z.string().min(1).max(2048).parse(client.label)
    const url = new URL(client.resource)

    if (
      client.expiresAt <= client.createdAt ||
      client.resource !== `${url.origin}/mcp` ||
      !['http:', 'https:'].includes(url.protocol)
    ) {
      throw restoreFailure()
    }
  }
  for (const selection of db.select().from(userClientWorkspaceAccess).all()) {
    const personalOwner = workspaces.get(selection.workspaceId)?.personalOwnerId

    if (personalOwner && clients.get(selection.authorizationId) !== personalOwner) {
      throw restoreFailure()
    }
  }
  const priorWorkspaceIds = new Set<string>()
  for (const policy of report?.collaborative?.workspaces ?? []) {
    if (priorWorkspaceIds.has(policy.id) || !workspaces.get(policy.id)?.organizationId) {
      throw restoreFailure()
    }

    priorWorkspaceIds.add(policy.id)
    const memberIds = new Set(policy.members.map((item) => item.id))
    const botIds = new Set(policy.bots.map((item) => item.id))
    const targets = new Map(
      policy.connections.map((item) => [item.id, new Set(item.tools.map((tool) => tool.id))]),
    )

    if (
      memberIds.size !== policy.members.length ||
      botIds.size !== policy.bots.length ||
      targets.size !== policy.connections.length
    ) {
      throw restoreFailure()
    }

    for (const grant of policy.grants) {
      const tools = targets.get(grant.connectionId)

      if (
        !tools ||
        !(grant.subjectKind === 'bot' ? botIds : memberIds).has(grant.subjectId) ||
        Object.keys(grant.selections).some((toolId) => !tools.has(toolId))
      ) {
        throw restoreFailure()
      }
    }
  }
  const invitations = new Map(
    db
      .select()
      .from(collaborativeInvitation)
      .all()
      .map((saved) => [saved.id, saved]),
  )
  for (const invitation of invitations.values()) {
    z.uuid().parse(invitation.id)
    if (invitation.email) {
      email.parse(invitation.email)
    }
    if (invitation.usedAt) {
      date.parse(invitation.usedAt)
      if (invitation.status !== 'accepted') {
        throw restoreFailure()
      }
    }
    role.parse(invitation.role)
    z.enum(['pending', 'accepted', 'canceled']).parse(invitation.status)

    if (date.parse(invitation.expiresAt) <= date.parse(invitation.createdAt)) {
      throw restoreFailure()
    }

    workspaceInvitationGrantsSchema.parse(invitation.initialGrants)
  }
  for (const row of db.select().from(workspaceInvitationConsent).all()) {
    invitationConsent.parse({ ...row, expiresAt: date.parse(row.expiresAt) })

    if (
      invitations.get(row.invitationId)?.organizationId !==
      workspaces.get(row.workspaceId)?.organizationId
    ) {
      throw restoreFailure()
    }
  }
  for (const row of db.select().from(accountInvitation).all()) {
    accountInvitationRecord.parse({
      ...row,
      createdAt: date.parse(row.createdAt),
      expiresAt: date.parse(row.expiresAt),
      usedAt: row.usedAt && date.parse(row.usedAt),
      revokedAt: row.revokedAt && date.parse(row.revokedAt),
    })
  }
  for (const row of db.select().from(collaborativeSession).all()) {
    session.parse({
      ...row,
      createdAt: date.parse(row.createdAt),
      updatedAt: date.parse(row.updatedAt),
      expiresAt: date.parse(row.expiresAt),
    })
  }
  for (const row of db.select().from(collaborativeVerification).all()) {
    validateVerification(
      verification.parse({
        ...row,
        createdAt: date.parse(row.createdAt),
        updatedAt: date.parse(row.updatedAt),
        expiresAt: date.parse(row.expiresAt),
      }),
    )
  }
  const linked = db.select().from(installationOperator).get()
  if (linked) {
    operator.parse(linked)
  }
  const issued = db.select().from(operatorSetupProof).get()

  if (issued && proof.parse(issued).generation !== (linked?.generation ?? 0)) {
    throw restoreFailure()
  }

  for (const row of db.select().from(operatorSetupContinuation).all()) {
    continuation.parse(row)

    if (!issued || row.proofDigest !== issued.digest || row.generation !== issued.generation) {
      throw restoreFailure()
    }
  }
  for (const row of db.select().from(restoreHistory).all()) {
    if (Object.hasOwn(collaborativeResetTables, row.category)) {
      const category = row.category as keyof typeof collaborativeResetTables
      const raw = camelRestoreRecord(restoreJson(Buffer.from(row.value)))
      collaborativeResetTables[category].parse(raw)
      if (category === 'collaborative_verification') {
        validateVerification(verification.parse(raw))
      }
    }
  }
}
