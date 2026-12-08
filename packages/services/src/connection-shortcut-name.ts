import { connectionShortcutNameMaxLength, normalizeShortcutSegment } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'

export const connectionShortcutNameConflictCode = 'CONNECTION_SHORTCUT_NAME_CONFLICT'

// Keep this rule aligned with the version 1 backfill in migration 0025.
export function deriveConnectionShortcutName(label: string) {
  const normalized = normalizeShortcutSegment(label).slice(0, 60).replace(/-$/, '')

  return `pbc-${normalized || 'connection'}`
}

export function scopedShortcutName(label: string, prefix: string) {
  const name = `pbc-${prefix}-${normalizeShortcutSegment(label) || 'connection'}`

  if (
    name.length > connectionShortcutNameMaxLength ||
    !/^pbc-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)
  ) {
    throw new OperationError(
      'INPUT_INVALID',
      `The shortcut "${name}" must use a portable name of at most ${connectionShortcutNameMaxLength} characters. Shorten the Connection name or Shortcut Prefix.`,
    )
  }

  return name
}

export function connectionShortcutNameConflict(name?: string) {
  return new OperationError(
    connectionShortcutNameConflictCode,
    name
      ? `The shortcut "${name}" already exists. Choose a different Connection name or Shortcut Prefix.`
      : 'Choose a different Connection name. Another Connection name generates the same shortcut.',
  )
}
