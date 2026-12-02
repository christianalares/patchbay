import type { OperatorProofPurpose } from '@patchbay/contracts'
import { and, eq } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import {
  collaborativeAccount,
  collaborativeMode,
  collaborativeSession,
  collaborativeVerification,
  installationOperator,
  operatorSetupContinuation,
  operatorSetupProof,
} from './collaborative-schema.js'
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
import type { createOwnerService } from './owner.js'
import { signupInvitationRecord } from './signup-invitation.js'

export function createOperatorSetup(
  db: BetterSQLite3Database,
  installationId: string,
  reserveAttempt: ReturnType<typeof createOwnerService>['reserveAttempt'],
) {
  const proofs = operatorProofs(installationId)

  function currentOperator() {
    return db.select().from(installationOperator).get()
  }

  function activeProof(generation: number) {
    return activeOperatorProof(db.select().from(operatorSetupProof).get(), generation)
  }

  function validContinuation(
    browser: string | undefined,
    id: string,
    expectedPurpose?: OperatorProofPurpose,
  ) {
    const browserDigest = proofs.browserDigest(browser)

    if (!browserDigest) {
      return null
    }

    const current = currentOperator()
    const purpose = current ? 'recovery' : 'setup'
    const proof = activeProof(current?.generation ?? 0)

    if (!proof || (expectedPurpose && purpose !== expectedPurpose)) {
      return null
    }

    const continuation = db
      .select()
      .from(operatorSetupContinuation)
      .where(eq(operatorSetupContinuation.browserDigest, browserDigest))
      .get()

    return matchesOperatorContinuation(continuation, id, proof) ? id : null
  }

  function pendingAccount(
    purpose: OperatorProofPurpose,
    browser: string | undefined,
    sessionId: string,
    userId: string,
  ) {
    const session = db
      .select({
        userId: collaborativeSession.userId,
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
      .where(eq(collaborativeSession.id, sessionId))
      .get()

    if (
      !session?.continuationId ||
      session.userId !== userId ||
      session.expiresAt.getTime() <= Date.now() ||
      !validContinuation(browser, session.continuationId, purpose)
    ) {
      return null
    }

    return session.githubAccountId
  }

  return {
    currentOperator,
    pendingAccount,
    invite(email: unknown) {
      const record = signupInvitationRecord(email)
      db.insert(collaborativeVerification)
        .values(record)
        .onConflictDoUpdate({
          target: collaborativeVerification.id,
          set: { updatedAt: record.updatedAt, expiresAt: record.expiresAt },
        })
        .run()

      return { email: record.value, expiresAt: record.expiresAt.toISOString() }
    },
    allowsPublicSignup() {
      return db.select().from(collaborativeMode).get()?.publicSignup === true
    },
    configurePublicSignup(input: unknown) {
      const settings = operatorSignupSettings(input)
      db.update(collaborativeMode).set(settings).where(eq(collaborativeMode.singleton, 1)).run()

      return settings
    },
    validContinuation,
    async issue(purpose: OperatorProofPurpose, deliver: (code: string) => Promise<void>) {
      const current = requireOperatorState(purpose, currentOperator())
      const proof = await proofs.issue(purpose, current?.generation ?? 0, deliver)
      db.transaction((tx) => {
        tx.delete(operatorSetupContinuation).run()
        tx.insert(operatorSetupProof)
          .values(proof)
          .onConflictDoUpdate({
            target: operatorSetupProof.singleton,
            set: proof,
          })
          .run()
      })

      return { expiresAt: new Date(proof.expiresAt).toISOString() }
    },
    begin(purpose: OperatorProofPurpose, input: unknown, peer: string) {
      const current = requireOperatorState(purpose, currentOperator())
      reserveAttempt('setup', peer)
      const continuation = proofs.continuation(
        purpose,
        input,
        activeProof(current?.generation ?? 0),
      )

      if (!continuation) {
        throw invalidOperatorProof(purpose)
      }

      db.insert(operatorSetupContinuation).values(continuation.record).run()

      return { browser: continuation.browser, id: continuation.record.id }
    },
    confirm(
      purpose: OperatorProofPurpose,
      input: unknown,
      browser: string | undefined,
      sessionId: string,
      userId: string,
    ) {
      const requested = readOperatorConfirmation(input)

      db.transaction((tx) => {
        const current = requireOperatorState(purpose, currentOperator())
        const githubAccountId = pendingAccount(purpose, browser, sessionId, userId)
        const binding = confirmOperatorBinding(purpose, requested, githubAccountId, userId, current)
        tx.insert(installationOperator)
          .values(binding)
          .onConflictDoUpdate({
            target: installationOperator.singleton,
            set: binding,
          })
          .run()
        tx.delete(operatorSetupProof).run()
        tx.delete(operatorSetupContinuation).run()
      })
    },
  }
}

type SqliteOperatorSetup = ReturnType<typeof createOperatorSetup>

export type OperatorSetup = {
  [K in keyof SqliteOperatorSetup]: (
    ...args: Parameters<SqliteOperatorSetup[K]>
  ) => ReturnType<SqliteOperatorSetup[K]> | Promise<Awaited<ReturnType<SqliteOperatorSetup[K]>>>
}
