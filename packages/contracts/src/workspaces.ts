import { z } from 'zod'

export const personalWorkspaceName = 'Personal Workspace'
export const personalShortcutPrefix = 'personal'
export const connectionShortcutNameMaxLength = 64
const maxShortcutPrefixLength = connectionShortcutNameMaxLength - 'pbc--x'.length

export const workspaceIdSchema = z.object({ id: z.uuid() })

const personalPrefix = /^personal(?:-|$)/

export function normalizeShortcutSegment(label: string) {
  return label
    .replace(/[^A-Za-z0-9]+/g, '-')
    .toLowerCase()
    .replace(/^-|-$/g, '')
}

export function suggestShortcutPrefix(name: string) {
  const normalized = normalizeShortcutSegment(name)
  const shared = personalPrefix.test(normalized) ? `shared-${normalized}` : normalized

  return shared.slice(0, 24).replace(/-$/, '') || 'workspace'
}

const shortcutPrefixSchema = z
  .string()
  .trim()
  .min(1, 'Enter a Shortcut Prefix.')
  .max(
    maxShortcutPrefixLength,
    `Use ${maxShortcutPrefixLength} characters or fewer to leave room for the Connection name.`,
  )
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Use lowercase letters, numbers, and single hyphens between words.',
  )
  .refine(
    (prefix) => !personalPrefix.test(prefix),
    'Choose a prefix outside the reserved personal shortcut names.',
  )

export const workspaceShortcutPrefixEditSchema = workspaceIdSchema.extend({
  prefix: shortcutPrefixSchema,
  observedPrefix: shortcutPrefixSchema,
})

const workspaceNameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Enter a Workspace name.')
    .max(100, 'Use 100 characters or fewer.'),
})

export const workspaceCreateSchema = workspaceNameSchema.extend({
  prefix: z.union([z.literal(''), shortcutPrefixSchema]).optional(),
})

export const workspaceRenameSchema = workspaceNameSchema.extend(workspaceIdSchema.shape)

export const workspaceMemberRemovalSchema = workspaceIdSchema.extend({
  memberId: z.string().min(1).max(128),
})

export const workspaceMembersRequestSchema = workspaceIdSchema.extend({
  personalId: workspaceIdSchema.shape.id,
})

export const workspaceMemberRemovalRequestSchema = workspaceMemberRemovalSchema.extend(
  workspaceMembersRequestSchema.shape,
)

const editableWorkspaceRoleSchema = z.enum(['member', 'admin'])

export const workspaceMemberRoleEditSchema = workspaceMemberRemovalSchema.extend({
  role: editableWorkspaceRoleSchema,
  observedRole: editableWorkspaceRoleSchema,
})

export const workspaceMemberRoleEditRequestSchema = workspaceMemberRoleEditSchema.extend(
  workspaceMembersRequestSchema.shape,
)
