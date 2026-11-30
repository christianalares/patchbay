import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { OperationError } from '@patchbay/utils'
import { initializingKeyName, publishInitializedFile, syncStoragePath } from './initialization.js'
import {
  incompleteState,
  newPublication,
  publicationName,
  readPublication,
  writePublication,
} from './installation-publication.js'

export async function readInstallationKey(
  dataDir: string,
  databaseExists = existsSync(join(dataDir, 'patchbay.sqlite')),
  storage?: 'postgresql',
) {
  const path = join(dataDir, 'installation.key')
  const publicationExists = existsSync(join(dataDir, publicationName))

  if (!existsSync(path)) {
    if (databaseExists) {
      throw unavailableKey()
    }

    const stagedPath = join(dataDir, initializingKeyName)

    if (publicationExists) {
      if (!existsSync(stagedPath)) {
        throw unavailableKey()
      }

      const stagedKey = readFileSync(stagedPath)

      if (stagedKey.length !== 32) {
        throw unavailableKey()
      }

      const publication = await readPublication(dataDir, stagedKey)

      if (publication?.phase !== 'initializing' || publication.storage !== storage) {
        throw unavailableKey()
      }
    } else {
      rmSync(stagedPath, { force: true })
      const key = randomBytes(32)
      writeFileSync(stagedPath, key, {
        flag: 'wx',
        mode: 0o600,
        flush: true,
      })
      // The initializing record must never outlive its only recoverable key name.
      syncStoragePath(dataDir)
      writePublication(dataDir, key, newPublication(storage))
    }

    publishInitializedFile(stagedPath, path)
  } else if (!databaseExists && !publicationExists) {
    throw incompleteState()
  }

  const key = readFileSync(path)

  if (key.length !== 32) {
    throw unavailableKey()
  }

  return key
}

export function unavailableKey() {
  return new OperationError(
    'KEY_UNAVAILABLE',
    'The installation key is missing or invalid. Restore the matching key or a complete backup; no replacement key was generated.',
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
