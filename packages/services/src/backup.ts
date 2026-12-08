import { fork } from 'node:child_process'
import { createCipheriv, createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { OperationError } from '@patchbay/utils'
import { maxPostgresSnapshotBytes } from './restore-format.js'

export const maxBackupBytes = maxPostgresSnapshotBytes + 128 * 1024

export function backupFailure(code = 'BACKUP_FAILED') {
  return new OperationError(
    code,
    code === 'BACKUP_BUSY'
      ? 'Backup capture is busy. Retry explicitly after it finishes; no tool was invoked.'
      : 'Backup export did not complete. Check private storage and use stopped export for a large or busy installation.',
  )
}

export function backupSecretBytes(input: string) {
  const bytes = Buffer.from(input, 'utf8')

  if (
    bytes.length < 16 ||
    bytes.length > 1024 ||
    /[\0\r\n]/u.test(input) ||
    bytes.toString('utf8') !== input
  ) {
    bytes.fill(0)

    throw new OperationError(
      'INPUT_INVALID',
      'Supply a backup secret of 16–1024 UTF-8 bytes without NUL or line breaks. Keep it separately; it cannot be recovered or reset.',
    )
  }

  return bytes
}

export function backupOrigin(value: string | undefined | null) {
  const url = value && URL.canParse(value) ? new URL(value) : null

  if (
    !url ||
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new OperationError(
      'BACKUP_ORIGIN_REQUIRED',
      'The stopped installation has no saved canonical origin. Supply its exact --origin URL for recovery metadata; this does not change hosting configuration.',
    )
  }

  return url.origin
}

export async function deriveKey(secret: Buffer, salt: Buffer, signal: AbortSignal) {
  signal.throwIfAborted()
  const child = fork(fileURLToPath(new URL('./backup-kdf.js', import.meta.url)), [], {
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    serialization: 'advanced',
  })
  const closed = once(child, 'close')
  const abort = () => {
    child.kill('SIGKILL')
  }
  signal.addEventListener('abort', abort, { once: true })
  let result: Buffer | undefined
  child.on('message', (value: unknown) => {
    if (Buffer.isBuffer(value) && value.length === 32) {
      result = value
    } else {
      child.kill('SIGKILL')
    }
  })
  try {
    child.send({ secret, salt })
    if (signal.aborted) {
      abort()
    }
    await closed
    signal.throwIfAborted()

    if (!result) {
      throw backupFailure()
    }

    return result
  } catch (error) {
    child.kill('SIGKILL')
    await closed.catch(() => {})
    result?.fill(0)

    throw error
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

export function backupComponent(bytes: Buffer) {
  return { length: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
}

export function encryptBackup(input: {
  key: Buffer
  salt: Buffer
  nonce: Buffer
  version: 2
  manifest: Buffer
  exportTime: string
  installationKey: Buffer
  publication: Buffer
  payloadLength: number
  payload: () => AsyncIterable<Buffer>
  signal: AbortSignal
  dispose: () => Promise<void>
  assert?: (() => void) | undefined
}) {
  const { signal, version, manifest, installationKey, publication } = input
  const length =
    4 + manifest.length + installationKey.length + publication.length + input.payloadLength
  const header = Buffer.alloc(48)
  header.write('PBYBKUP\0', 0, 'ascii')
  header.writeUInt16BE(version, 8)
  header.writeUInt16BE(1, 10)
  input.salt.copy(header, 12)
  input.nonce.copy(header, 28)
  header.writeBigUInt64BE(BigInt(length), 40)
  const prefix = Buffer.alloc(4)
  prefix.writeUInt32BE(manifest.length)
  const cipher = createCipheriv('aes-256-gcm', input.key, input.nonce, { authTagLength: 16 })
  cipher.setAAD(header)
  const assert = () => {
    signal.throwIfAborted()
    input.assert?.()
  }

  return {
    receipt: {
      exportId: randomUUID(),
      completed: true,
      snapshotTime: input.exportTime,
      formatVersion: version,
      producerVersion: '0.1.0',
      byteCount: length + 64,
    },
    signal,
    dispose: input.dispose,
    async *bytes() {
      try {
        assert()
        yield header
        for (const bytes of [prefix, manifest, installationKey, publication]) {
          assert()
          yield cipher.update(bytes)
        }
        for await (const chunk of input.payload()) {
          assert()
          yield cipher.update(chunk)
        }
        assert()
        yield cipher.final()
        yield cipher.getAuthTag()
      } finally {
        installationKey.fill(0)
      }
    },
  }
}
