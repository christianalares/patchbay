import { closeSync, fsyncSync, openSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'

export function publishInitializedFile(stagedPath: string, finalPath: string) {
  syncStoragePath(stagedPath)
  renameSync(stagedPath, finalPath)
  syncStoragePath(dirname(finalPath))
}

export function syncStoragePath(path: string) {
  const descriptor = openSync(path, 'r')

  try {
    fsyncSync(descriptor)
  } finally {
    closeSync(descriptor)
  }
}
