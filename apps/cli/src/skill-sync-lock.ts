import { randomUUID } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  linkSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  type Stats,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { OperationError, tryCatch } from '@patchbay/utils'
import { hasCode } from './skill-sync-files.js'

const lockPath = '.patchbay-skills.lock'
const ownerPattern = /^owner-([1-9][0-9]*)-([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/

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

type Owner = { path: string; pid: number; nonce: string; inode: Stats }

function readOwner(path: string): Owner | undefined {
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (!info) {
    return undefined
  }
  if (!info.isFile() || info.size > 80) {
    throw syncLocked()
  }

  let descriptor: number | undefined
  try {
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const inode = fstatSync(descriptor)
    const token = readFileSync(descriptor, 'utf8')
    const match = ownerPattern.exec(token)
    const pid = Number(match?.[1])
    const nonce = match?.[2]
    if (!inode.isFile() || !Number.isSafeInteger(pid) || !nonce || !sameInode(info, inode)) {
      throw syncLocked()
    }
    return { path, pid, nonce, inode }
  } catch (error) {
    if (descriptor === undefined && error instanceof Error && hasCode(error, 'ENOENT')) {
      return undefined
    }
    throw error
  } finally {
    if (descriptor !== undefined) {
      closeSync(descriptor)
    }
  }
}

function sameInode(left: Stats, right: Stats | undefined) {
  return right?.dev === left.dev && right.ino === left.ino
}

function ownerStillPresent({ path, inode, nonce, pid }: Owner) {
  const observed = readOwner(path)
  return observed?.nonce === nonce && observed.pid === pid && sameInode(inode, observed.inode)
}

function removeOwnFile(path: string, inode: Stats) {
  const current = lstatSync(path, { throwIfNoEntry: false })
  if (current?.isFile() && sameInode(inode, current)) {
    unlinkSync(path)
  }
}

function stagedOwnerPath(nonce: string) {
  return `.patchbay-skills-lock-owner-${nonce}`
}

function ownerExited({ pid }: Owner) {
  try {
    process.kill(pid, 0)
    return false
  } catch (error) {
    return error instanceof Error && hasCode(error, 'ESRCH')
  }
}

async function claimLock(candidate: Owner, assertRoot: () => void) {
  let path = lockPath
  const lineage: Owner[] = []
  const seen = new Set<string>()
  while (true) {
    assertRoot()
    const [error] = await tryCatch(() => linkSync(candidate.path, path))
    if (!error) {
      const current = { ...candidate, path }
      let verified = false
      try {
        // A predecessor may have released the chain just before our link succeeded.
        verified = lineage.every(ownerStillPresent)
        if (!verified) {
          throw syncLocked()
        }
        return [...lineage, current]
      } finally {
        if (!verified) {
          removeOwnFile(path, current.inode)
        }
      }
    }
    if (!hasCode(error, 'EEXIST')) {
      throw error
    }

    const incumbent = readOwner(path)
    if (!incumbent) {
      continue
    }
    if (seen.has(incumbent.nonce) || !ownerExited(incumbent)) {
      throw syncLocked()
    }

    // Contenders for an exited owner elect one successor with an exclusive link.
    // Keep the old record until the live successor is finished with the destination.
    seen.add(incumbent.nonce)
    lineage.push(incumbent)
    path = `.patchbay-skills.lock-after-${incumbent.nonce}`
  }
}

async function lockSkillDirectory<T>(assertRoot: () => void, run: () => Promise<T>) {
  const nonce = randomUUID()
  const path = stagedOwnerPath(nonce)
  const pid = process.pid
  assertRoot()
  writeFileSync(path, `owner-${pid}-${nonce}`, { flag: 'wx', mode: 0o600, flush: true })
  const inode = lstatSync(path)
  let lease: Owner[] = []
  try {
    lease = await claimLock({ path, pid, nonce, inode }, assertRoot)
    assertRoot()
    removeOwnFile(path, inode)
    return await run()
  } finally {
    assertRoot()
    // Release the root record first while the live successor still excludes all
    // contenders following the old chain. Those contenders recheck the lineage.
    for (const owner of lease) {
      if (ownerStillPresent(owner)) {
        removeOwnFile(owner.path, owner.inode)
        removeOwnFile(stagedOwnerPath(owner.nonce), owner.inode)
      }
    }
    removeOwnFile(path, inode)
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
