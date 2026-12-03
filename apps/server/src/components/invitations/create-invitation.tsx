import type { assignableInvitationRoles } from '@patchbay/contracts'
import { useMutation } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { ConnectionWorkspace } from '../../lib/connection-workspace'
import { mutationOptions } from '../../mutations'
import { modals } from '../../overlays'
import { AccountInvitationForm } from '../forms/account-invitation-form'
import { WorkspaceInvitationForm } from '../forms/workspace-invitation-form'
import { Button } from '../ui/button'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { useDismissInvitationOnNavigation } from './use-dismiss-invitation-on-navigation'

type InvitationDraft =
  | { kind: 'account'; personalId: string }
  | {
      kind: 'workspace'
      scope: ConnectionWorkspace
      name: string
      roles: ReturnType<typeof assignableInvitationRoles>
    }

const formId = 'create-invitation'

function shareCreatedInvitation({ url }: { url: string }) {
  modals.replaceWithModal('shareInvitation', { url })
}

export function CreateInvitation(draft: InvitationDraft) {
  useDismissInvitationOnNavigation('createInvitation')

  return draft.kind === 'account' ? (
    <CreateAccountInvitation personalId={draft.personalId} />
  ) : (
    <CreateWorkspaceInvitation draft={draft} />
  )
}

function CreateAccountInvitation({ personalId }: { personalId: string }) {
  const mutation = useMutation(mutationOptions.identity.inviteAccount(personalId))

  return (
    <InvitationFormDialog
      title="Create account invitation"
      description="Each link lets one person sign up and get a Personal Workspace. Leave the email blank to let anyone with the link use it."
      pending={mutation.isPending}
    >
      <AccountInvitationForm
        id={formId}
        pending={mutation.isPending}
        error={mutation.error?.message}
        onSubmit={(input) => mutation.mutate(input, { onSuccess: shareCreatedInvitation })}
      />
    </InvitationFormDialog>
  )
}

function CreateWorkspaceInvitation({
  draft,
}: {
  draft: Extract<InvitationDraft, { kind: 'workspace' }>
}) {
  const mutation = useMutation(mutationOptions.invitations.issue(draft.scope))

  return (
    <InvitationFormDialog
      title="Invite member"
      description={`Invite someone to ${draft.name}. Leave the email blank to let anyone with the link use it once.`}
      pending={mutation.isPending}
      wide
    >
      <WorkspaceInvitationForm
        id={formId}
        roles={draft.roles}
        scope={draft.scope}
        pending={mutation.isPending}
        error={mutation.error?.message}
        onSubmit={(input) => mutation.mutate(input, { onSuccess: shareCreatedInvitation })}
      />
    </InvitationFormDialog>
  )
}

function InvitationFormDialog({
  title,
  description,
  pending,
  wide,
  children,
}: {
  title: string
  description: string
  pending: boolean
  wide?: boolean
  children: ReactNode
}) {
  return (
    <DialogContent
      className={
        wide
          ? 'max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-lg'
          : undefined
      }
      showCloseButton={!pending}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <div className={wide ? '-mx-6 overflow-y-auto px-6 py-1' : undefined}>{children}</div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</DialogClose>
        <Button type="submit" form={formId} disabled={pending}>
          {pending ? 'Creating…' : 'Create invitation'}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
