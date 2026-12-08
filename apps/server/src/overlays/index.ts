import { createPushModal } from 'pushmodal/base-ui'
import { RemoveConnection } from '../components/connections/remove-connection'
import { AddClientAccess } from '../components/consumer/add-client-access'
import { EditClientWorkspaceLimit } from '../components/consumer/client-workspace-limit'
import { DeletePersonalAuthorization } from '../components/consumer/delete-personal-authorization'
import { EditClientGrant } from '../components/consumer/edit-client-grant'
import { EditPersonalAuthorization } from '../components/consumer/edit-personal-authorization'
import { RemoveClientGrant } from '../components/consumer/remove-client-grant'
import { RevokePersonalAuthorization } from '../components/consumer/revoke-personal-authorization'
import { CreateInvitation } from '../components/invitations/create-invitation'
import { ManageInvitation } from '../components/invitations/manage-invitation'
import { ShareInvitation } from '../components/invitations/share-invitation'
import { AlertDialog } from '../components/ui/alert-dialog'
import { Dialog } from '../components/ui/dialog'
import { Sheet } from '../components/ui/sheet'
import { RemoveWorkspaceMember } from '../components/workspaces/remove-workspace-member'

export const modals = createPushModal({
  Wrapper: Dialog,
  modals: {
    addClientAccess: AddClientAccess,
    createInvitation: CreateInvitation,
    editClientGrant: EditClientGrant,
    editClientWorkspaceLimit: EditClientWorkspaceLimit,
    editPersonalAuthorization: EditPersonalAuthorization,
    shareInvitation: ShareInvitation,
  },
})
export const alerts = createPushModal({
  Wrapper: AlertDialog,
  modals: {
    manageInvitation: ManageInvitation,
    removeClientGrant: RemoveClientGrant,
    removeConnection: RemoveConnection,
    revokePersonalAuthorization: RevokePersonalAuthorization,
    deletePersonalAuthorization: DeletePersonalAuthorization,
    removeWorkspaceMember: RemoveWorkspaceMember,
  },
})
export const sheets = createPushModal({ Wrapper: Sheet, modals: {} })
