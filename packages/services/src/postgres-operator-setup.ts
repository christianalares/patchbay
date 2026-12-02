import { randomUUID } from 'node:crypto'
import type { OperatorProofPurpose } from '@patchbay/contracts'
import { and, eq, lt } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import {
  activeOperatorProof,
  confirmOperatorBinding,
  invalidOperatorProof,
  matchesOperatorContinuation,
  operatorProofs,
  operatorSignupSettings,
  readOperatorConfirmation,
  requireOperatorState,
} from './operator-proof-policy.js'
import type { OperatorSetup } from './operator-setup.js'
import {
  ownerAttemptLimit,
  ownerAttemptLimitReached,
  ownerAttemptWindowMs,
  ownerPeerAttemptLimit,
} from './owner-attempt-policy.js'
import type { PostgresDatabase } from './postgres-database.js'
import {
  collaborativeAccount,
  collaborativeMode,
  collaborativeSession,
  collaborativeVerification,
  installationOperator,
  operatorSetupContinuation,
  operatorSetupProof,
  ownerAttempt,
} from './postgres-schema.js'
import { signupInvitationRecord } from './signup-invitation.js'
import { storageCapabilityUnavailable } from './storage-configuration.js'

export function createPostgresOperatorSetup(storage: PostgresDatabase, installationId: string) {
  const proofs = operatorProofs(installationId)

  async function currentOperator(db: NodePgDatabase) {
    const [current] = await db.select().from(installationOperator)

    return current
  }

  async function activeProof(db: NodePgDatabase, generation: number) {
    const [proof] = await db.select().from(operatorSetupProof)

    return activeOperatorProof(proof, generation)
  }

  async function validContinuation(db: NodePgDatabase, browser: string | undefined, id: string) {
    const browserDigest = proofs.browserDigest(browser)
    if (!browserDigest) {
      return null
    }

    const current = await currentOperator(db)
    if (current) {
      return null
    }

    const proof = await activeProof(db, 0)
    if (!proof) {
      return null
    }

    const [continuation] = await db
      .select()
      .from(operatorSetupContinuation)
      .where(eq(operatorSetupContinuation.browserDigest, browserDigest))

    return matchesOperatorContinuation(continuation, id, proof) ? id : null
  }

  async function pendingAccount(
    db: NodePgDatabase,
    browser: string | undefined,
    sessionId: string,
    userId: string,
  ) {
    const [session] = await db
      .select({
        expiresAt: collaborativeSession.expiresAt,
        continuationId: collaborativeSession.setupContinuationId,
        githubAccountId: collaborativeAccount.accountId,
      })
      .from(collaborativeSession)
      .innerJoin(
        collaborativeAccount,
        and(
          eq(collaborativeAccount.userId, collaborativeSession.userId),
          eq(collaborativeAccount.providerId, 'github'),
        ),
      )
      .where(and(eq(collaborativeSession.id, sessionId), eq(collaborativeSession.userId, userId)))

    if (!session?.continuationId || session.expiresAt.getTime() <= Date.now()) {
      return null
    }

    const continuation = await validContinuation(db, browser, session.continuationId)

    return continuation ? session.githubAccountId : null
  }

  return {
    currentOperator: () => storage.run(currentOperator),
    pendingAccount(purpose, browser, sessionId, userId) {
      return purpose === 'setup'
        ? storage.run((db) => pendingAccount(db, browser, sessionId, userId))
        : null
    },
    async invite(email) {
      const record = signupInvitationRecord(email)
      await storage.run((db) => {
        return db
          .insert(collaborativeVerification)
          .values(record)
          .onConflictDoUpdate({
            target: collaborativeVerification.id,
            set: { updatedAt: record.updatedAt, expiresAt: record.expiresAt },
          })
      })

      return { email: record.value, expiresAt: record.expiresAt.toISOString() }
    },
    allowsPublicSignup() {
      return storage.run(async (db) => {
        const [mode] = await db.select().from(collaborativeMode)

        return mode?.publicSignup === true
      })
    },
    async configurePublicSignup(input) {
      const settings = operatorSignupSettings(input)
      await storage.run((db) => db.update(collaborativeMode).set(settings))

      return settings
    },
    validContinuation(browser, id, purpose) {
      return purpose === 'recovery' ? null : storage.run((db) => validContinuation(db, browser, id))
    },
    async issue(purpose, deliver) {
      requireSetup(purpose)
      const current = await storage.run(currentOperator)
      requireOperatorState(purpose, current)
      const proof = await proofs.issue(purpose, 0, deliver)
      await storage.transaction(async (db) => {
        await db.delete(operatorSetupContinuation)
        await db.insert(operatorSetupProof).values(proof).onConflictDoUpdate({
          target: operatorSetupProof.singleton,
          set: proof,
        })
      })

      return { expiresAt: new Date(proof.expiresAt).toISOString() }
    },
    async begin(purpose, input, peer) {
      requireSetup(purpose)
      const continuation = await storage.transaction(async (db) => {
        const current = await currentOperator(db)
        requireOperatorState(purpose, current)
        await reserveAttempt(db, peer)
        const proof = await activeProof(db, 0)
        const result = proofs.continuation(purpose, input, proof)
        if (result) {
          await db.insert(operatorSetupContinuation).values(result.record)
        }

        return result
      })

      if (!continuation) {
        // Commit the attempt even when the code was invalid.
        throw invalidOperatorProof(purpose)
      }

      return { browser: continuation.browser, id: continuation.record.id }
    },
    async confirm(purpose, input, browser, sessionId, userId) {
      requireSetup(purpose)
      const requested = readOperatorConfirmation(input)
      await storage.transaction(async (db) => {
        const current = await currentOperator(db)
        requireOperatorState(purpose, current)
        const account = await pendingAccount(db, browser, sessionId, userId)
        const binding = confirmOperatorBinding(purpose, requested, account, userId, current)
        await db.insert(installationOperator).values(binding)
        await db.delete(operatorSetupProof)
        await db.delete(operatorSetupContinuation)
      })
    },
  } satisfies OperatorSetup
}

function requireSetup(purpose: OperatorProofPurpose) {
  if (purpose !== 'setup') {
    throw storageCapabilityUnavailable()
  }
}

async function reserveAttempt(db: NodePgDatabase, peer: string) {
  const now = Date.now()
  await db.delete(ownerAttempt).where(lt(ownerAttempt.attemptedAt, now - ownerAttemptWindowMs))
  const attempts = await db
    .select({ attemptedAt: ownerAttempt.attemptedAt, peer: ownerAttempt.peer })
    .from(ownerAttempt)
    .where(eq(ownerAttempt.purpose, 'setup'))
    .orderBy(ownerAttempt.attemptedAt)
    .limit(ownerAttemptLimit)
  if (
    attempts.length >= ownerAttemptLimit ||
    attempts.filter((attempt) => attempt.peer === peer).length >= ownerPeerAttemptLimit
  ) {
    throw ownerAttemptLimitReached(now, attempts[0]?.attemptedAt ?? now)
  }

  await db
    .insert(ownerAttempt)
    .values({ id: randomUUID(), purpose: 'setup', peer, attemptedAt: now })
}
