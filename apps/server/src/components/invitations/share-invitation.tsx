import { Button } from '../ui/button'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { InvitationLink } from './invitation-link'
import { useDismissInvitationOnNavigation } from './use-dismiss-invitation-on-navigation'

export function ShareInvitation({ url }: { url: string }) {
  useDismissInvitationOnNavigation('shareInvitation')

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Invitation link</DialogTitle>
        <DialogDescription>
          Copy this single-use link and share it with the recipient.
        </DialogDescription>
      </DialogHeader>
      <InvitationLink url={url} />
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Done</DialogClose>
      </DialogFooter>
    </DialogContent>
  )
}
