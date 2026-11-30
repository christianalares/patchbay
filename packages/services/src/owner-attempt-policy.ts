import { OperationError } from '@patchbay/utils'

export class OwnerFailure extends OperationError {
  constructor(
    code: string,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(code, message)
  }
}

export const ownerAttemptWindowMs = 300_000
export const ownerAttemptLimit = 10
export const ownerPeerAttemptLimit = 30

export function ownerAttemptLimitReached(now: number, first: number) {
  return new OwnerFailure(
    'RATE_LIMITED',
    'Too many attempts. Wait before trying again.',
    Math.max(1, Math.ceil((first + ownerAttemptWindowMs - now) / 1000)),
  )
}
