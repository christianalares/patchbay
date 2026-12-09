import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  type Stats,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { skillBundleByteLimit, skillRootFile } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { hashSyncBytes, type InstalledSkill } from './skill-sync-evidence.js'
import { hasCode } from './skill-sync-files.js'
import { sameDirectory, withPinnedDirectory } from './skill-sync-lock.js'

export function changedSkillPath(path: string) {
  return new OperationError(
    'SKILL_SYNC_PATH_CHANGED',
    `Local Skills path ${path} changed during sync.`,
  )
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

function entryAt(path: string) {
  return lstatSync(path, { throwIfNoEntry: false })
}

function sameFile(expected: Stats | undefined, current: Stats | undefined) {
  return (
    !!expected?.isFile() &&
    !!current?.isFile() &&
    expected.dev === current.dev &&
    expected.ino === current.ino
  )
}

function checkedFile(path: string, hash: string) {
  const info = entryAt(path)
  if (!info?.isFile() || info.size > skillBundleByteLimit + 65) {
    throw changedSkillPath(path)
  }

  const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const pinned = fstatSync(file)
    if (
      !sameFile(info, pinned) ||
      hashSyncBytes(readFileSync(file)) !== hash ||
      !sameFile(pinned, entryAt(path))
    ) {
      throw changedSkillPath(path)
    }
    return pinned
  } finally {
    closeSync(file)
  }
}

function inspectTree(path: string, evidence: InstalledSkill, allowMissing = false) {
  const expectedFiles = new Map(evidence.files.map(({ path, sha256 }) => [path, sha256]))
  const expectedFolders = expectedDirectories([...expectedFiles.keys()])
  const files = new Map<string, Stats>()
  const folders = new Map<string, Stats>()
  const root = resolve(path)
  const device = lstatSync('.').dev

  function visit(relative: string, info: Stats) {
    if (info.dev !== device || !expectedFolders.has(relative)) {
      throw changedSkillPath(path)
    }
    folders.set(relative, info)
    withPinnedDirectory(join(root, relative), info, () => {
      const entries = readdirSync('.', { withFileTypes: true })
      for (const entry of entries) {
        const name = join(relative, entry.name)
        if (entry.isDirectory()) {
          visit(name, lstatSync(entry.name))
          continue
        }

        const hash = expectedFiles.get(name)
        if (!entry.isFile() || !hash) {
          throw changedSkillPath(path)
        }
        files.set(name, checkedFile(entry.name, hash))
      }
    })
  }

  const info = entryAt(path)
  if (!info?.isDirectory()) {
    throw changedSkillPath(path)
  }
  visit('.', info)
  if (
    !allowMissing &&
    (files.size !== expectedFiles.size || folders.size !== expectedFolders.size)
  ) {
    throw changedSkillPath(path)
  }

  return { info, files, folders }
}

export async function installedFilesMatch(evidence: InstalledSkill, path = evidence.path) {
  const [error] = await tryCatch(() => inspectTree(path, evidence))
  if (
    error &&
    !['ENOENT', 'ENOTDIR', 'ELOOP', 'SKILL_SYNC_PATH_CHANGED'].some((code) => hasCode(error, code))
  ) {
    throw error
  }
  return !error
}

function syncCurrentDirectory() {
  const directory = openSync('.', constants.O_RDONLY | constants.O_DIRECTORY)
  try {
    fsyncSync(directory)
  } finally {
    closeSync(directory)
  }
}

function createTree(
  path: string,
  evidence: InstalledSkill,
  assertRoot: () => void,
  publish: (file: InstalledSkill['files'][number]) => void,
) {
  assertRoot()
  mkdirSync(path, { mode: path.startsWith('.') ? 0o700 : 0o755 })
  const claimed = new Map([['.', lstatSync(path)]])
  const root = resolve(path)
  const folders = [...expectedDirectories(evidence.files.map((file) => file.path))].sort()
  for (const folder of folders) {
    if (folder === '.') {
      continue
    }
    assertRoot()
    const parent = claimed.get(dirname(folder))
    if (!parent) {
      throw changedSkillPath(path)
    }
    const created = withPinnedDirectory(join(root, dirname(folder)), parent, () => {
      const name = basename(folder)
      mkdirSync(name)
      return lstatSync(name)
    })
    claimed.set(folder, created)
  }

  // Publish supporting files first so the loader sees SKILL.md once its files exist.
  const orderedFiles = [...evidence.files].sort((left, right) => {
    return Number(left.path === skillRootFile) - Number(right.path === skillRootFile)
  })
  for (const file of orderedFiles) {
    assertRoot()
    const parent = claimed.get(dirname(file.path))
    if (!parent) {
      throw changedSkillPath(path)
    }
    withPinnedDirectory(join(root, dirname(file.path)), parent, () => publish(file))
  }
  for (const [folder, info] of claimed) {
    assertRoot()
    withPinnedDirectory(join(root, folder), info, syncCurrentDirectory)
  }
  assertRoot()
  syncCurrentDirectory()
}

export function stageSkill(
  path: string,
  evidence: InstalledSkill,
  contents: Map<string, Buffer>,
  assertRoot: () => void,
) {
  createTree(path, evidence, assertRoot, ({ path, sha256 }) => {
    const bytes = contents.get(path)
    if (!bytes || hashSyncBytes(bytes) !== sha256) {
      throw changedSkillPath(path)
    }
    const file = openSync(basename(path), 'wx', 0o644)
    try {
      writeFileSync(file, bytes)
      fsyncSync(file)
    } finally {
      closeSync(file)
    }
  })
}

export async function publishNewSkill(
  stage: string,
  evidence: InstalledSkill,
  assertRoot: () => void,
) {
  const staged = inspectTree(stage, evidence)
  const source = resolve(stage)
  const [error] = await tryCatch(() =>
    createTree(evidence.path, evidence, assertRoot, (file) => {
      const path = join(source, file.path)
      if (!sameFile(staged.files.get(file.path), checkedFile(path, file.sha256))) {
        throw changedSkillPath(stage)
      }
      linkSync(path, basename(file.path))
    }),
  )
  if (error) {
    if (hasCode(error, 'EEXIST')) {
      throw changedSkillPath(evidence.path)
    }
    throw error
  }
}

export async function publishedSkillMatches(stage: string, skill: InstalledSkill) {
  const [error, matches] = await tryCatch(() => {
    const staged = inspectTree(stage, skill)
    const live = inspectTree(skill.path, skill)
    return [...live.files].every(([path, info]) => sameFile(info, staged.files.get(path)))
  })
  if (
    error &&
    !['ENOENT', 'ENOTDIR', 'ELOOP', 'SKILL_SYNC_PATH_CHANGED'].some((code) => hasCode(error, code))
  ) {
    throw error
  }
  return !!matches
}

export function retireSkill(skill: InstalledSkill, backup: string, assertRoot: () => void) {
  assertRoot()
  const observed = inspectTree(skill.path, skill)
  assertRoot()
  if (!sameDirectory(observed.info, entryAt(skill.path)) || entryAt(backup)) {
    throw changedSkillPath(skill.path)
  }
  renameSync(skill.path, backup)
  syncCurrentDirectory()
  if (!sameDirectory(observed.info, entryAt(backup))) {
    throw changedSkillPath(backup)
  }
}

export function clearSkillTree(path: string, evidence: InstalledSkill, assertRoot: () => void) {
  assertRoot()
  if (!entryAt(path)) {
    return
  }

  // After manifest publication, prior cleanup may have removed some verified entries.
  const tree = inspectTree(path, evidence, true)
  const root = resolve(path)
  for (const { path: file, sha256 } of evidence.files) {
    const expected = tree.files.get(file)
    if (!expected) {
      continue
    }
    const parent = tree.folders.get(dirname(file))
    if (!parent) {
      throw changedSkillPath(path)
    }
    assertRoot()
    withPinnedDirectory(join(root, dirname(file)), parent, () => {
      const name = basename(file)
      if (!sameFile(expected, checkedFile(name, sha256))) {
        throw changedSkillPath(path)
      }
      unlinkSync(name)
      syncCurrentDirectory()
    })
  }
  for (const [folder, info] of [...tree.folders].reverse()) {
    assertRoot()
    if (folder === '.') {
      if (!sameDirectory(info, entryAt(path))) {
        throw changedSkillPath(path)
      }
      rmdirSync(path)
      syncCurrentDirectory()
      continue
    }

    const parent = tree.folders.get(dirname(folder))
    if (!parent) {
      throw changedSkillPath(path)
    }
    withPinnedDirectory(join(root, dirname(folder)), parent, () => {
      const name = basename(folder)
      if (!sameDirectory(info, entryAt(name))) {
        throw changedSkillPath(path)
      }
      rmdirSync(name)
      syncCurrentDirectory()
    })
  }
}
