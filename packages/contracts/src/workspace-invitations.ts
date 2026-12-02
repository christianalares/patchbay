import { z } from 'zod'
import { invitationEmailSchema } from './collaborative-identity.js'
import { connectionGrantPolicySchema } from './connection-grants.js'
import { workspaceIdSchema } from './workspaces.js'

const workspaceRoleSchema = z.enum(['member', 'admin', 'owner'])
type WorkspaceRole = z.infer<typeof workspaceRoleSchema>

export const workspaceRoleLabels = {
  owner: 'Workspace Owner',
  admin: 'Workspace Admin',
  member: 'Workspace Member',
} satisfies Record<WorkspaceRole, string>

export function assignableInvitationRoles(role: WorkspaceRole): WorkspaceRole[] {
  switch (role) {
    case 'owner':
      return [...workspaceRoleSchema.options]
    case 'admin':
      return ['member']
    case 'member':
      return []
  }
}

export const workspaceInvitationGrantsSchema = z
  .array(connectionGrantPolicySchema)
  .refine(
    (grants) => new Set(grants.map(({ connectionId }) => connectionId)).size === grants.length,
    'Each Connection can receive one initial grant.',
  )
  .refine((grants) => {
    return grants.every(({ mode, changes }) => {
      return changes.every(({ selected }) => mode === 'selected' && selected)
    })
  }, 'Choose individual tools only in Selected tools mode.')

export const workspaceInvitationFormSchema = z.object({
  email: invitationEmailSchema,
  role: workspaceRoleSchema,
  grants: workspaceInvitationGrantsSchema,
})

export const workspaceInvitationCreateSchema = workspaceInvitationFormSchema.extend({
  workspaceId: workspaceIdSchema.shape.id,
  personalId: workspaceIdSchema.shape.id,
  grants: workspaceInvitationGrantsSchema.default([]),
  email: invitationEmailSchema.default(''),
})

export const workspaceInvitationIdSchema = z.object({ invitationId: z.uuid() })

export const workspaceInvitationAcceptSchema = workspaceInvitationIdSchema.extend({
  consentId: z.uuid(),
})

export const invitationStatusSchema = z.enum([
  'active',
  'used',
  'revoked',
  'expired',
  'unavailable',
])
export type InvitationStatus = z.infer<typeof invitationStatusSchema>

export const invitationManagementScopeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('account'), personalId: workspaceIdSchema.shape.id }),
  z.strictObject({
    kind: z.literal('workspace'),
    personalId: workspaceIdSchema.shape.id,
    workspaceId: workspaceIdSchema.shape.id,
  }),
])

export const invitationManagementActionSchema = z.strictObject({
  scope: invitationManagementScopeSchema,
  invitationId: workspaceInvitationIdSchema.shape.invitationId,
  action: z.enum(['revoke', 'delete']),
})

export function invitationPath(invitationId: string) {
  return `/invitations/${invitationId}`
}
