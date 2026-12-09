import { isUtf8 } from 'node:buffer'
import { constants } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, realpath, rename, rmdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { OperationError, tryCatch } from '@patchbay/utils'

export function hasCode(error: Error, code: string) {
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

export async function syncDirectory(path: string) {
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

export async function writeStagedFile(path: string, contents: string | Buffer, mode: number) {
  const file = await open(path, 'wx', mode)
  try {
    await file.writeFile(contents)
    await file.sync()
  } finally {
    await file.close()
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
    const staged = join(stage, 'settings.json')
    const current = await readSkillSyncFile(staged)
    if (current === contents) {
      await unlink(staged)
    }
    await rmdir(stage)
  }
}
