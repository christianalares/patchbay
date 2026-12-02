import { useMutation } from '@tanstack/react-query'
import { type MutationInput, mutationOptions } from '../../mutations'
import { alerts } from '../../overlays'
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { FieldError } from '../ui/field'

export function ManageInvitation({
  scope,
  invitationId,
  action,
}: {
  scope: Parameters<typeof mutationOptions.invitations.manage>[0]
} & MutationInput['invitations']['manage']) {
  const manageInvitationMutation = useMutation(mutationOptions.invitations.manage(scope))
  const revoke = action === 'revoke'

  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>
          {revoke ? 'Revoke this invitation?' : 'Delete this invitation?'}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {revoke
            ? 'Anyone with the link will lose the ability to use this invitation.'
            : 'This permanently removes the invitation from your history.'}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {manageInvitationMutation.error && (
        <FieldError>{manageInvitationMutation.error.message}</FieldError>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={manageInvitationMutation.isPending}>Cancel</AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={manageInvitationMutation.isPending}
          onClick={() => {
            manageInvitationMutation.mutate(
              { invitationId, action },
              {
                onSuccess: () => {
                  alerts.popModal()
                },
              },
            )
          }}
        >
          {revoke ? 'Confirm revocation' : 'Confirm deletion'}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  )
}
