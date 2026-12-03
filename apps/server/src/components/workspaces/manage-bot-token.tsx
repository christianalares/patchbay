import { useMutation } from '@tanstack/react-query'
import { useId } from 'react'
import type { ConnectionWorkspace } from '../../lib/connection-workspace'
import { mutationOptions } from '../../mutations'
import { modals } from '../../overlays'
import type { QueryOutput } from '../../queries'
import { BotTokenForm } from '../forms/bot-token-form'
import { Button } from '../ui/button'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { useDismissBotModalOnNavigation } from './use-dismiss-bot-modal-on-navigation'

export function ManageBotToken({
  scope,
  botId,
  token,
}: {
  scope: ConnectionWorkspace
  botId: string
  token?: Pick<QueryOutput['bots']['inspect']['tokens'][number], 'id' | 'name'>
}) {
  const formId = useId()
  const issueMutation = useMutation(mutationOptions.bots.issue(scope, botId))
  const rotateMutation = useMutation(mutationOptions.bots.rotate(scope, botId))
  const mutation = token ? rotateMutation : issueMutation
  useDismissBotModalOnNavigation('manageBotToken')

  return (
    <DialogContent showCloseButton={!mutation.isPending}>
      <DialogHeader>
        <DialogTitle>{token ? `Rotate ${token.name}` : 'Create token'}</DialogTitle>
        {token && (
          <DialogDescription>
            The selected token stops working when its replacement is issued.
          </DialogDescription>
        )}
      </DialogHeader>
      <BotTokenForm
        id={formId}
        {...(token && { existingName: token.name })}
        pending={mutation.isPending}
        error={mutation.error?.message}
        onSubmit={(input) => {
          const onSuccess = ({ tokenId }: { tokenId: string }) => {
            if (document.visibilityState === 'visible') {
              modals.replaceWithModal('revealBotToken', { scope, botId, tokenId })
            } else {
              modals.popModal('manageBotToken')
            }
          }
          if (token) {
            rotateMutation.mutate({ tokenId: token.id, lifetime: input.lifetime }, { onSuccess })
          } else {
            issueMutation.mutate(input, { onSuccess })
          }
        }}
      />
      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={mutation.isPending} />}>
          Cancel
        </DialogClose>
        <Button type="submit" form={formId} disabled={mutation.isPending}>
          {token
            ? rotateMutation.isPending
              ? 'Rotating…'
              : 'Rotate token'
            : issueMutation.isPending
              ? 'Creating…'
              : 'Create token'}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
