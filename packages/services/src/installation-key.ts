import { createHmac, timingSafeEqual } from 'node:crypto'
import { OperationError } from '@patchbay/utils'

export function unavailableKey() {
  return new OperationError(
    'KEY_UNAVAILABLE',
    'The installation key is missing or invalid. Restore the matching AUTH_SECRET, key file, or complete backup.',
  )
}

export function keyVerifier(key: Buffer, installationId: string) {
  return createHmac('sha256', key)
    .update(`patchbay.installation.v1\0${installationId}`)
    .digest('hex')
}

export function verifyInstallationKey(key: Buffer, installationId: string, saved: string | null) {
  const expected = Buffer.from(keyVerifier(key, installationId), 'hex')
  const actual = Buffer.from(saved ?? '', 'hex')

  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw unavailableKey()
  }
}
