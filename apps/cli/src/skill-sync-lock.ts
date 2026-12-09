import { randomUUID } from 'node:crypto'
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  type Stats,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { OperationError, tryCatch } from '@patchbay/utils'
import { hasCode } from './skill-sync-files.js'

const lockPath = '.patchbay-skills.lock'
const ownerPattern = /^owner-([1-9][0-9]*)-[a-f0-9-]{36}$/

export function sameDirectory(left: Stats, right: Stats | undefined) {
  return !!right?.isDirectory() && left.dev === right.dev && left.ino === right.ino
}

export function withPinnedDirectory<T>(path: string, expected: Stats, run: () => T) {
  const caller = process.cwd()
  process.chdir(path)
  try {
    if (!sameDirectory(expected, lstatSync('.')) || realpathSync(path) !== path) {
      throw new OperationError('SKILL_SYNC_PATH_CHANGED', 'A Skills directory changed during sync.')
    }
    return run()
  } finally {
    process.chdir(caller)
  }
}

function syncLocked() {
  return new OperationError(
    'SKILL_SYNC_LOCKED',
    'The selected Skills directory has an active sync or an unrecognized lock.',
  )
}

function removeLockOwner(path: string, directory: Stats, owner: string) {
  const target = join(process.cwd(), path)
  const current = lstatSync(target, { throwIfNoEntry: false })
  if (!sameDirectory(directory, current)) {
    return
  }

  withPinnedDirectory(target, directory, () => {
    if (lstatSync(owner, { throwIfNoEntry: false })?.isFile()) {
      unlinkSync(owner)
    }
  })
  const remaining = lstatSync(target, { throwIfNoEntry: false })
  if (sameDirectory(directory, remaining)) {
    // rmdir only removes an empty lock. A new contender publishes a populated one.
    rmdirSync(path)
  }
}

function releaseDeadLock() {
  const info = lstatSync(lockPath, { throwIfNoEntry: false })
  if (!info) {
    return
  }
  if (!info.isDirectory()) {
    throw syncLocked()
  }

  const path = join(process.cwd(), lockPath)
  const owners = withPinnedDirectory(path, info, () => readdirSync('.'))
  const [owner] = owners
  const pid = owner && ownerPattern.exec(owner)?.[1]
  if (owners.length !== 1 || !owner || !pid) {
    throw syncLocked()
  }

  try {
    process.kill(Number(pid), 0)
  } catch (error) {
    if (error instanceof Error && hasCode(error, 'ESRCH')) {
      removeLockOwner(lockPath, info, owner)
      return
    }
  }
  throw syncLocked()
}

async function lockSkillDirectory<T>(assertRoot: () => void, run: () => Promise<T>) {
  const id = randomUUID()
  const prepared = `.patchbay-skills-lock-${id}`
  const owner = `owner-${process.pid}-${id}`
  mkdirSync(prepared, { mode: 0o700 })
  const info = lstatSync(prepared)
  try {
    withPinnedDirectory(join(process.cwd(), prepared), info, () => {
      writeFileSync(owner, '', { flag: 'wx', mode: 0o600 })
    })
    assertRoot()
    const [error] = await tryCatch(() => renameSync(prepared, lockPath))
    if (error) {
      if (!['EEXIST', 'ENOTEMPTY'].some((code) => hasCode(error, code))) {
        throw error
      }
      releaseDeadLock()
      assertRoot()
      renameSync(prepared, lockPath)
    }

    return await run()
  } finally {
    assertRoot()
    removeLockOwner(prepared, info, owner)
    removeLockOwner(lockPath, info, owner)
  }
}

export async function withSkillSyncLock<T>(
  directory: string,
  run: (assertRoot: () => void) => Promise<T>,
) {
  const root = lstatSync(directory)
  const assertRoot = () => {
    const current = lstatSync(directory, { throwIfNoEntry: false })
    if (
      !sameDirectory(root, current) ||
      !sameDirectory(root, lstatSync('.')) ||
      realpathSync(directory) !== directory
    ) {
      throw new OperationError(
        'SKILL_SYNC_DIRECTORY_CHANGED',
        'The selected Skills directory changed during sync.',
      )
    }
  }

  // The sync command owns the process. Anchor direct child mutations to the selected root.
  const caller = process.cwd()
  process.chdir(directory)
  try {
    assertRoot()
    return await lockSkillDirectory(assertRoot, () => run(assertRoot))
  } finally {
    process.chdir(caller)
  }
}
