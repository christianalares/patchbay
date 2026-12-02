import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { installationStatusSchema } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { publishInitializedFile } from './initialization.js'

export const publicationName = 'installation-state.json'
export const stagedPublicationName = 'installation-state-initializing.json'

const identitySchema = installationStatusSchema.pick({
  installationId: true,
  createdAt: true,
})

type InstallationIdentity = ReturnType<typeof identitySchema.parse>
type PublicationStorage =
  | { storage?: undefined }
  | { storage: 'postgresql'; authorityEpoch: string }
type PublicationIdentity = InstallationIdentity & {
  phase: 'initializing' | 'published'
}
type Publication = PublicationIdentity & PublicationStorage

export function newPublication(storage?: 'postgresql'): Publication {
  const identity: PublicationIdentity = {
    phase: 'initializing',
    installationId: randomUUID(),
    createdAt: new Date().toISOString(),
  }

  return storage
    ? { ...identity, storage, authorityEpoch: randomBytes(32).toString('hex') }
    : identity
}

export async function readPublication(dataDir: string, key: Buffer) {
  const path = join(dataDir, publicationName)

  if (!existsSync(path)) {
    return null
  }

  const [error, publication] = await tryCatch(() => {
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'))

    if (
      typeof value !== 'object' ||
      value === null ||
      !('version' in value) ||
      value.version !== 1 ||
      !('phase' in value) ||
      (value.phase !== 'initializing' && value.phase !== 'published') ||
      !('verifier' in value) ||
      typeof value.verifier !== 'string' ||
      !/^[a-f0-9]{64}$/.test(value.verifier)
    ) {
      throw incompleteState()
    }

    const identity = identitySchema.parse(value)
    const publication: Publication = {
      ...identity,
      phase: value.phase,
      ...readPublicationStorage(value),
    }
    const expected = Buffer.from(publicationVerifier(key, publication), 'hex')
    const actual = Buffer.from(value.verifier, 'hex')

    if (!timingSafeEqual(actual, expected)) {
      throw incompleteState()
    }

    return publication
  })

  if (error) {
    throw incompleteState()
  }

  return publication
}

function readPublicationStorage(value: object): PublicationStorage {
  if (!('storage' in value) && !('authorityEpoch' in value)) {
    return {}
  }

  if (
    !('storage' in value) ||
    value.storage !== 'postgresql' ||
    !('authorityEpoch' in value) ||
    typeof value.authorityEpoch !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.authorityEpoch)
  ) {
    throw incompleteState()
  }

  return { storage: value.storage, authorityEpoch: value.authorityEpoch }
}

export function writePublication(dataDir: string, key: Buffer, publication: Publication) {
  const stagedPath = join(dataDir, stagedPublicationName)
  rmSync(stagedPath, { force: true })
  writeFileSync(stagedPath, serializePublication(key, publication), {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
  publishInitializedFile(stagedPath, join(dataDir, publicationName))
}

export function serializePublication(key: Buffer, publication: Publication) {
  return Buffer.from(
    `${JSON.stringify({ version: 1, ...publication, verifier: publicationVerifier(key, publication) })}\n`,
  )
}

export function postgresPublication(identity: InstallationIdentity & { authorityEpoch: string }) {
  return {
    installationId: identity.installationId,
    createdAt: identity.createdAt,
    authorityEpoch: identity.authorityEpoch,
    storage: 'postgresql' as const,
    phase: 'published' as const,
  }
}

export function verifyPublicationIdentity(
  publication: Publication | null,
  identity: InstallationIdentity | undefined,
) {
  if (
    publication &&
    (publication.installationId !== identity?.installationId ||
      publication.createdAt !== identity?.createdAt)
  ) {
    throw incompleteState()
  }
}

function publicationVerifier(key: Buffer, publication: Publication) {
  return createHmac('sha256', key)
    .update(
      JSON.stringify([
        'patchbay.installation-state.v1',
        publication.phase,
        publication.installationId,
        publication.createdAt,
        ...(publication.storage ? [publication.storage, publication.authorityEpoch] : []),
      ]),
    )
    .digest('hex')
}

export function incompleteState() {
  return new OperationError(
    'STATE_INCOMPLETE',
    'The installation state is missing, invalid, or does not match its database. Restore the matching database, key, and installation-state.json from a complete backup; no replacement database was created.',
  )
}
