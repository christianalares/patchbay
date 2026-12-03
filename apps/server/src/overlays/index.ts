import { createPushModal } from 'pushmodal/base-ui'
import { EnrollmentReveal } from '../components/access-groups/enrollment-reveal'
import { RemoveAccessGroup } from '../components/access-groups/remove-access-group'
import { RevokeClientAuthorization } from '../components/access-groups/revoke-client-authorization'
import { RemoveConnection } from '../components/connections/remove-connection'
import { RemoveCredentialScope } from '../components/connections/remove-credential-scope'
import { DeletePersonalAuthorization } from '../components/consumer/delete-personal-authorization'
import { EditPersonalAuthorization } from '../components/consumer/edit-personal-authorization'
import { RevokePersonalAuthorization } from '../components/consumer/revoke-personal-authorization'
import { CreateInvitation } from '../components/invitations/create-invitation'
import { ManageInvitation } from '../components/invitations/manage-invitation'
import { ShareInvitation } from '../components/invitations/share-invitation'
import { AlertDialog } from '../components/ui/alert-dialog'
import { Dialog } from '../components/ui/dialog'
import { Sheet } from '../components/ui/sheet'
import { CreateBot } from '../components/workspaces/create-bot'
import { DeleteBot } from '../components/workspaces/delete-bot'
import { DeleteBotToken } from '../components/workspaces/delete-bot-token'
import { EditBot } from '../components/workspaces/edit-bot'
import { ManageBotToken } from '../components/workspaces/manage-bot-token'
import { RemoveWorkspaceMember } from '../components/workspaces/remove-workspace-member'
import { RevealBotToken } from '../components/workspaces/reveal-bot-token'
import { RevokeBotToken } from '../components/workspaces/revoke-bot-token'

export const modals = createPushModal({
  Wrapper: Dialog,
  modals: {
    createBot: CreateBot,
    createInvitation: CreateInvitation,
    editBot: EditBot,
    editPersonalAuthorization: EditPersonalAuthorization,
    enrollmentReveal: EnrollmentReveal,
    manageBotToken: ManageBotToken,
    revealBotToken: RevealBotToken,
    shareInvitation: ShareInvitation,
  },
})
export const alerts = createPushModal({
  Wrapper: AlertDialog,
  modals: {
    manageInvitation: ManageInvitation,
    removeConnection: RemoveConnection,
    removeCredentialScope: RemoveCredentialScope,
    removeAccessGroup: RemoveAccessGroup,
    revokeClientAuthorization: RevokeClientAuthorization,
    revokePersonalAuthorization: RevokePersonalAuthorization,
    deletePersonalAuthorization: DeletePersonalAuthorization,
    deleteBotToken: DeleteBotToken,
    deleteBot: DeleteBot,
    revokeBotToken: RevokeBotToken,
    removeWorkspaceMember: RemoveWorkspaceMember,
  },
})
export const sheets = createPushModal({ Wrapper: Sheet, modals: {} })
