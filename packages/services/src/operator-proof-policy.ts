import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  type OperatorProofPurpose,
  operatorConfirmationInputSchema,
  operatorSetupSchema,
  publicSignupSettingsSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'

type Binding = { userId: string; generation: number }
type Proof = { digest: string; expiresAt: number; generation: number }
type Continuation = { id: string; proofDigest: string; generation: number }

export function invalidOperatorProof(purpose: OperatorProofPurpose) {
  return new OperationError(
    purpose === 'setup' ? 'INVALID_SETUP_CODE' : 'INVALID_RECOVERY_CODE',
    `The ${purpose} code is invalid or expired. Issue a new code locally with Patchbay stopped.`,
  )
}

export function requireOperatorState(purpose: OperatorProofPurpose, current: Binding | undefined) {
  if (purpose === 'setup' && current) {
    throw new OperationError('SETUP_COMPLETE', 'An Installation Operator is already linked.')
  }

  if (purpose === 'recovery' && !current) {
    throw new OperationError(
      'SETUP_REQUIRED',
      'Claim the installation before recovering Installation Operator access.',
    )
  }

  return current
}

export function activeOperatorProof(proof: Proof | undefined, generation: number) {
  return proof && proof.generation === generation && proof.expiresAt > Date.now() ? proof : null
}

export function matchesOperatorContinuation(
  continuation: Continuation | undefined,
  id: string,
  proof: Proof,
) {
  return (
    continuation?.id === id &&
    continuation.proofDigest === proof.digest &&
    continuation.generation === proof.generation
  )
}

export function operatorSignupSettings(input: unknown) {
  const settings = publicSignupSettingsSchema.safeParse(input)

  if (!settings.success) {
    throw new OperationError('INPUT_INVALID', 'Submit only the publicSignup setting as a boolean.')
  }

  return settings.data
}

export function readOperatorConfirmation(input: unknown) {
  const requested = operatorConfirmationInputSchema.safeParse(input)

  if (!requested.success) {
    throw new OperationError(
      'INPUT_INVALID',
      'Confirm the GitHub account shown on the confirmation page.',
    )
  }

  return requested.data.githubAccountId
}

export function confirmOperatorBinding(
  purpose: OperatorProofPurpose,
  requestedAccount: string,
  pendingAccount: string | null,
  userId: string,
  current: Binding | undefined,
): Binding {
  if (!pendingAccount) {
    throw invalidOperatorProof(purpose)
  }

  if (pendingAccount !== requestedAccount) {
    throw new OperationError(
      purpose === 'setup' ? 'SETUP_ACCOUNT_CHANGED' : 'RECOVERY_ACCOUNT_CHANGED',
      'The GitHub account has changed. Reload the confirmation page and review the account.',
    )
  }

  if (current?.userId === userId) {
    throw new OperationError(
      'OPERATOR_ACCOUNT_UNCHANGED',
      'This GitHub account is already the Installation Operator. Continue recovery with a different account.',
    )
  }

  return { userId, generation: (current?.generation ?? 0) + 1 }
}

export function operatorProofs(installationId: string) {
  function digest(purpose: 'code' | 'recovery-code' | 'browser', value: string) {
    return createHash('sha256')
      .update(`patchbay-operator-setup-v1\0${installationId}\0${purpose}\0${value}`)
      .digest('hex')
  }

  function codeDigest(purpose: OperatorProofPurpose, code: string) {
    return digest(purpose === 'setup' ? 'code' : 'recovery-code', code)
  }

  return {
    browserDigest(browser: string | undefined) {
      return browser && /^[A-Za-z0-9_-]{43}$/.test(browser) ? digest('browser', browser) : null
    },
    async issue(
      purpose: OperatorProofPurpose,
      generation: number,
      deliver: (code: string) => Promise<void>,
    ) {
      const command = purpose === 'setup' ? 'setup' : 'recover'
      const code = `pb_operator_${command}_${randomBytes(32).toString('base64url')}`
      // The stopped CLI holds the installation lock through delivery and commit.
      await deliver(code)

      return {
        digest: codeDigest(purpose, code),
        expiresAt: Date.now() + 15 * 60 * 1000,
        generation,
      }
    },
    continuation(purpose: OperatorProofPurpose, input: unknown, proof: Proof | null) {
      const parsed = operatorSetupSchema.safeParse(input)
      const saved = Buffer.from(proof?.digest ?? '', 'hex')

      if (
        !parsed.success ||
        !proof ||
        saved.length !== 32 ||
        !timingSafeEqual(saved, Buffer.from(codeDigest(purpose, parsed.data.code), 'hex'))
      ) {
        return null
      }

      const browser = randomBytes(32).toString('base64url')

      return {
        browser,
        record: {
          id: randomUUID(),
          browserDigest: digest('browser', browser),
          proofDigest: proof.digest,
          generation: proof.generation,
        },
      }
    },
  }
}
