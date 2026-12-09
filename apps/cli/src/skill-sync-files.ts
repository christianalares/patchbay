import { isUtf8 } from 'node:buffer'
import { createHash } from 'node:crypto'
import { constants, linkSync, lstatSync, mkdirSync, realpathSync, type Stats } from 'node:fs'
import {
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  unlink,
} from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { skillRootFile } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import {
  type InstalledSkill,
  type SkillSyncManifest,
  skillSyncJournalName,
  skillSyncManifestName,
} from './skill-sync-evidence.js'

export type SkillInstallation = {
  evidence: InstalledSkill
  contents: Map<string, Buffer>
}

function hasCode(error: Error, code: string) {
  return 'code' in error && error.code === code
}

export async function inspectPath(path: string) {
  const [error, info] = await tryCatch(() => lstat(path))
  if (error && !hasCode(error, 'ENOENT')) {
    throw error
  }

  return info
}

export async function ensureDirectory(path: string) {
  const [error] = await tryCatch(() => mkdir(path, { mode: 0o700 }))
  if (error && !hasCode(error, 'EEXIST')) {
    throw error
  }

  const info = await lstat(path)
  if (!info.isDirectory()) {
    throw new OperationError(
      'SKILL_SYNC_DIRECTORY_INVALID',
      'Choose a writable Skills directory without a symbolic link at its root.',
    )
  }

  return realpath(path)
}

async function openRegularFile(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  const [error, info] = await tryCatch(() => file.stat())
  if (!error && info.isFile()) {
    return file
  }

  await file.close()
  throw (
    error ?? new OperationError('SKILL_SYNC_FILE_INVALID', 'Expected a regular Skills sync file.')
  )
}

export async function readSkillSyncFile(path: string) {
  const [error, file] = await tryCatch(() => openRegularFile(path))
  if (error) {
    if (hasCode(error, 'ENOENT')) {
      return undefined
    }
    throw error
  }

  try {
    const bytes = await file.readFile()
    if (!isUtf8(bytes)) {
      throw new OperationError('SKILL_SYNC_FILE_INVALID', 'Expected a UTF-8 Skills sync file.')
    }

    return bytes.toString('utf8')
  } finally {
    await file.close()
  }
}

async function syncDirectory(path: string) {
  const descriptor = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY,
  )
  try {
    await descriptor.sync()
  } finally {
    await descriptor.close()
  }
}

async function writeStagedFile(path: string, contents: string | Buffer, mode: number) {
  const file = await open(path, 'wx', mode)
  try {
    await file.writeFile(contents)
    await file.sync()
  } finally {
    await file.close()
  }
}

function sameDirectory(left: Stats, right: Stats | null) {
  return !!right?.isDirectory() && left.dev === right.dev && left.ino === right.ino
}

export async function withSkillSyncLock<T>(
  directory: string,
  run: (assertRoot: () => Promise<void>) => Promise<T>,
) {
  const root = await lstat(directory)
  const assertRoot = async () => {
    const current = await inspectPath(directory)
    const pinned = await lstat('.')
    const canonical = await realpath(directory)
    if (!sameDirectory(root, current) || !sameDirectory(root, pinned) || canonical !== directory) {
      throw new OperationError(
        'SKILL_SYNC_DIRECTORY_CHANGED',
        'The selected Skills directory changed during sync.',
      )
    }
  }

  // This command owns the process. Relative writes stay anchored to this directory
  // even if an ancestor of its canonical path is replaced while sync is in progress.
  const callerDirectory = process.cwd()
  process.chdir(directory)
  try {
    await assertRoot()
    return await lockSkillDirectory(root, () => run(assertRoot))
  } finally {
    process.chdir(callerDirectory)
  }
}

async function lockSkillDirectory<T>(root: Stats, run: () => Promise<T>) {
  const lockPath = '.patchbay-skills.lock'
  const [error] = await tryCatch(() => mkdir(lockPath, { mode: 0o700 }))
  if (error) {
    if (hasCode(error, 'EEXIST')) {
      throw new OperationError(
        'SKILL_SYNC_LOCKED',
        'The selected Skills directory has an active or interrupted sync.',
      )
    }
    throw error
  }

  const lock = await lstat(lockPath)
  try {
    if (await inspectPath(skillSyncJournalName)) {
      throw new OperationError(
        'SKILL_SYNC_PENDING',
        'An interrupted sync has pending ownership evidence in the selected Skills directory.',
      )
    }
    return await run()
  } finally {
    const pinned = await lstat('.')
    if (sameDirectory(root, pinned)) {
      const currentLock = await inspectPath(lockPath)
      if (sameDirectory(lock, currentLock)) {
        await rmdir(lockPath)
      }
    }
  }
}

function expectedDirectories(paths: string[]) {
  const directories = new Set(['.'])
  for (const path of paths) {
    let parent = dirname(path)
    while (!directories.has(parent)) {
      directories.add(parent)
      parent = dirname(parent)
    }
  }
  return directories
}

export async function installedFilesMatch(evidence: InstalledSkill) {
  const files = new Map(evidence.files.map(({ path, sha256 }) => [path, sha256]))
  const directories = expectedDirectories([...files.keys()])

  async function checkTree(relativeDirectory: string): Promise<boolean> {
    const path = join(evidence.path, relativeDirectory)
    const info = await inspectPath(path)
    if (!info?.isDirectory() || !directories.delete(relativeDirectory)) {
      return false
    }

    const entries = await readdir(path, { withFileTypes: true })
    for (const entry of entries) {
      const relativePath =
        relativeDirectory === '.' ? entry.name : `${relativeDirectory}/${entry.name}`
      if (entry.isDirectory()) {
        const matches = await checkTree(relativePath)
        if (!matches) {
          return false
        }
        continue
      }

      const expected = files.get(relativePath)
      if (!entry.isFile() || !expected) {
        return false
      }

      const file = await openRegularFile(join(path, entry.name))
      try {
        const hash = createHash('sha256')
        for await (const chunk of file.createReadStream({ autoClose: false })) {
          hash.update(chunk)
        }
        if (hash.digest('hex') !== expected) {
          return false
        }

        files.delete(relativePath)
      } finally {
        await file.close()
      }
    }

    return true
  }

  const [error, matches] = await tryCatch(() => checkTree('.'))
  if (error) {
    if (
      ['ENOENT', 'ENOTDIR', 'ELOOP', 'SKILL_SYNC_FILE_INVALID'].some((code) => hasCode(error, code))
    ) {
      return false
    }
    throw error
  }

  return matches && directories.size === 0 && files.size === 0
}

async function stageSkill(stage: string, { evidence, contents }: SkillInstallation) {
  const folder = join(stage, evidence.path)
  await mkdir(folder)
  for (const [path, bytes] of contents) {
    const destination = join(folder, path)
    await mkdir(dirname(destination), { recursive: true })
    await writeStagedFile(destination, bytes, 0o644)
  }
  for (const directory of expectedDirectories([...contents.keys()])) {
    await syncDirectory(join(folder, directory))
  }
}

function inClaimedDirectory<T>(parent: string, expected: Stats | undefined, operation: () => T) {
  const root = process.cwd()
  const destination = join(root, parent)
  process.chdir(destination)
  try {
    const pinned = lstatSync('.')
    if (
      !expected ||
      !sameDirectory(expected, pinned) ||
      realpathSync(destination) !== destination
    ) {
      throw new OperationError(
        'SKILL_SYNC_PATH_CHANGED',
        'A local Skills directory changed during publication.',
      )
    }

    return operation()
  } finally {
    process.chdir(root)
  }
}

async function publishNewSkill(
  stage: string,
  skill: InstalledSkill,
  assertRoot: () => Promise<void>,
) {
  const { path } = skill
  const [error] = await tryCatch(async () => {
    await assertRoot()
    await mkdir(path)
    const root = await lstat(path)
    const claimed = new Map([['.', root]])
    const supportingPaths = skill.files
      .map((file) => file.path)
      .filter((file) => file !== skillRootFile)
    const folders = [...expectedDirectories(supportingPaths)].sort()
    for (const folder of folders) {
      if (folder === '.') {
        continue
      }

      await assertRoot()
      const parent = dirname(folder)
      const info = inClaimedDirectory(join(path, parent), claimed.get(parent), () => {
        const name = basename(folder)
        mkdirSync(name)
        return lstatSync(name)
      })
      claimed.set(folder, info)
    }

    // Exclusive links preserve occupied paths. The loader can open the bundle once SKILL.md appears.
    for (const file of [...supportingPaths, skillRootFile]) {
      await assertRoot()
      const parent = dirname(file)
      const stagedFile = resolve(stage, path, file)
      inClaimedDirectory(join(path, parent), claimed.get(parent), () => {
        linkSync(stagedFile, basename(file))
      })
    }
    for (const folder of folders) {
      await syncDirectory(join(path, folder))
    }
  })
  if (error) {
    if (hasCode(error, 'EEXIST')) {
      throw new OperationError(
        'SKILL_SYNC_PATH_CHANGED',
        `Local Skills path ${path} became occupied during sync.`,
      )
    }
    throw error
  }
}

async function assertManifestUnchanged(beforeText: string | undefined) {
  const current = await readSkillSyncFile(skillSyncManifestName)
  if (current !== beforeText) {
    throw new OperationError(
      'SKILL_SYNC_MANIFEST_CHANGED',
      'The Skills manifest changed during sync.',
    )
  }
}

export async function publishSkillSync({
  before,
  beforeText,
  after,
  installs,
  assertRoot,
}: {
  before: SkillSyncManifest | null
  beforeText: string | undefined
  after: SkillSyncManifest
  installs: SkillInstallation[]
  assertRoot: () => Promise<void>
}) {
  if (JSON.stringify(before) === JSON.stringify(after)) {
    return
  }

  await assertRoot()
  const stage = await mkdtemp('.patchbay-skills-stage-')
  try {
    for (const skill of installs) {
      await stageSkill(stage, skill)
    }

    const stagedManifest = join(stage, 'manifest.json')
    const journal = skillSyncJournalName
    await writeStagedFile(stagedManifest, `${JSON.stringify(after, null, 2)}\n`, 0o600)
    await assertRoot()
    await assertManifestUnchanged(beforeText)

    if (installs.length > 0) {
      const pending = {
        version: 1,
        before,
        after,
        paths: installs.map(({ evidence }) => ({
          path: evidence.path,
          before: null,
          after: evidence,
        })),
      }
      const stagedJournal = join(stage, 'pending.json')
      await writeStagedFile(stagedJournal, `${JSON.stringify(pending, null, 2)}\n`, 0o600)
      await link(stagedJournal, journal)
      await syncDirectory('.')
      for (const { evidence } of installs) {
        await publishNewSkill(stage, evidence, assertRoot)
      }

      await syncDirectory('.')
      for (const { evidence } of installs) {
        const matches = await installedFilesMatch(evidence)
        if (!matches) {
          throw new OperationError(
            'SKILL_SYNC_PATH_CHANGED',
            `Local Skills path ${evidence.path} changed before ownership could be recorded.`,
          )
        }
      }
    }

    await assertRoot()
    await assertManifestUnchanged(beforeText)
    if (before) {
      await rename(stagedManifest, skillSyncManifestName)
    } else {
      await link(stagedManifest, skillSyncManifestName)
    }

    await syncDirectory('.')
    if (installs.length > 0) {
      await unlink(journal)
      await syncDirectory('.')
    }
  } finally {
    await assertRoot()
    await rm(stage, { recursive: true, force: true })
  }
}

export async function saveSkillSyncSettings(directory: string, path: string, contents: string) {
  const saved = await readSkillSyncFile(path)
  if (saved === contents) {
    return
  }

  const stage = await mkdtemp(join(directory, '.skills-settings-'))
  try {
    const file = join(stage, 'settings.json')
    await writeStagedFile(file, contents, 0o600)
    await rename(file, path)
    await syncDirectory(directory)
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}
