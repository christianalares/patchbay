import {
  accountInvitationSchema,
  clientGrantEditorSchema,
  clientGrantSaveSchema,
  clientSkillAccessSchema,
  clientWorkspaceAccessSchema,
  clientWorkspaceLimitSchema,
  connectionAccessMatrixSchema,
  connectionEditSchema,
  connectionFormSchema,
  connectionIdSchema,
  connectionRemoveSchema,
  connectionScopeTokenFormSchema,
  connectionSettingsSchema,
  dashboardSkillDeleteSchema,
  dashboardSkillSetStatusSchema,
  invitationManagementActionSchema,
  invitationManagementScopeSchema,
  memberConnectionGrantSaveSchema,
  memberConnectionGrantTargetSchema,
  operatorProofPurposeSchema,
  operatorSetupSchema,
  personalClientRenameSchema,
  personalClientRevokeSchema,
  personalClientTargetSchema,
  skillLibraryInputSchema,
  skillLocalSyncPrefixInputSchema,
  workspaceCreateSchema,
  workspaceIdSchema,
  workspaceInvitationAcceptSchema,
  workspaceInvitationCreateSchema,
  workspaceInvitationFormSchema,
  workspaceInvitationIdSchema,
  workspaceMemberRemovalRequestSchema,
  workspaceMembersRequestSchema,
} from '@patchbay/contracts'
import * as activity from './activity'
import * as catalog from './catalog'
import * as connections from './connections'
import * as consumer from './consumer'
import * as identity from './identity'
import { status } from './installation'
import * as invitations from './invitations'
import * as memberConnectionGrants from './member-connection-grants'
import * as skills from './skills'
import * as workspaces from './workspaces'

export const serverFns = {
  identity,
  workspaces,
  invitations,
  catalog,
  activity,
  consumer,
  skills,
  connections,
  memberConnectionGrants,
  installation: { status },
}

export const inputValidators = {
  memberConnectionGrants: {
    matrix: connectionAccessMatrixSchema,
    save: memberConnectionGrantSaveSchema,
    remove: memberConnectionGrantTargetSchema,
  },
  identity: {
    setup: operatorSetupSchema,
    inviteAccount: accountInvitationSchema,
    operatorConfirmation: operatorProofPurposeSchema,
  },
  workspaces: {
    create: workspaceCreateSchema,
    members: workspaceMembersRequestSchema,
    removeMember: workspaceMemberRemovalRequestSchema,
  },
  invitations: {
    list: invitationManagementScopeSchema,
    manage: invitationManagementActionSchema,
    inspect: workspaceInvitationIdSchema,
    issue: workspaceInvitationCreateSchema,
    accept: workspaceInvitationAcceptSchema,
    form: workspaceInvitationFormSchema,
  },
  consumer: {
    personalAuthorizations: workspaceIdSchema,
    clientGrantEditor: clientGrantEditorSchema,
    saveClientGrant: clientGrantSaveSchema,
    renamePersonalAuthorization: personalClientRenameSchema,
    setClientWorkspaceAccess: clientWorkspaceAccessSchema,
    setClientWorkspaceLimit: clientWorkspaceLimitSchema,
    setClientSkillAccess: clientSkillAccessSchema,
    revokePersonalAuthorization: personalClientRevokeSchema,
    deletePersonalAuthorization: personalClientTargetSchema,
  },
  skills: {
    library: skillLibraryInputSchema,
    setStatus: dashboardSkillSetStatusSchema,
    setLocalSyncPrefix: skillLocalSyncPrefixInputSchema,
    deleteSkill: dashboardSkillDeleteSchema,
  },
  connections: {
    scopeTokenForm: connectionScopeTokenFormSchema,
    create: connectionSettingsSchema,
    edit: connectionEditSchema,
    probe: connectionIdSchema,
    remove: connectionRemoveSchema,
    form: connectionFormSchema,
  },
}
