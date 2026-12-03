import { tryCatch } from '@patchbay/utils'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { type ConnectionWorkspace, workspaceAccessDenied } from '../../lib/connection-workspace'
import { clearDeniedWorkspaceQueries } from '../../lib/protected-cache'
import { unwrapRequestResult } from '../../lib/request-result'
import { modals } from '../../overlays'
import { serverFns } from '../../server-fns'
import { Button } from '../ui/button'
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { Input } from '../ui/input'
import { useDismissBotModalOnNavigation } from './use-dismiss-bot-modal-on-navigation'

export function RevealBotToken({
  scope,
  botId,
  tokenId,
}: {
  scope: ConnectionWorkspace
  botId: string
  tokenId: string
}) {
  const client = useQueryClient()
  const [secret, setSecret] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed'>()
  useDismissBotModalOnNavigation('revealBotToken')

  useEffect(() => {
    const request = new AbortController()
    function dismiss() {
      request.abort()
      setSecret(undefined)
      modals.popModal('revealBotToken')
    }
    function hide() {
      flushSync(dismiss)
    }
    function visibilityChanged() {
      if (document.visibilityState === 'hidden') {
        hide()
      }
    }
    if (document.visibilityState === 'hidden') {
      dismiss()

      return
    }

    window.addEventListener('pagehide', hide)
    document.addEventListener('visibilitychange', visibilityChanged)
    void tryCatch(async () => {
      const response = await serverFns.bots.reveal({
        data: { scope, input: { botId, tokenId } },
        headers: { 'X-Patchbay-Request': '1' },
        signal: request.signal,
      })

      return unwrapRequestResult(response)
    }).then(([error, token]) => {
      if (request.signal.aborted || document.visibilityState === 'hidden') {
        return
      }
      if (workspaceAccessDenied(error)) {
        clearDeniedWorkspaceQueries(client, scope.personalId, scope.workspaceId)
        dismiss()

        return
      }
      if (error) {
        setFailed(true)
      } else {
        setSecret(token.secret)
      }
    })

    return () => {
      request.abort()
      window.removeEventListener('pagehide', hide)
      document.removeEventListener('visibilitychange', visibilityChanged)
    }
  }, [botId, client, scope, tokenId])

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Bot token</DialogTitle>
        <DialogDescription>Use this value as the Bot’s bearer token.</DialogDescription>
      </DialogHeader>
      {secret ? (
        <Input
          aria-label="Bot token"
          className="font-mono"
          readOnly
          autoComplete="off"
          spellCheck={false}
          value={secret}
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : failed ? (
        <p role="alert" className="text-sm text-destructive">
          Could not reveal this token.
        </p>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          Loading token…
        </p>
      )}
      {copyStatus === 'failed' && <p role="status">Select and copy the token manually.</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => modals.popModal('revealBotToken')}>
          Done
        </Button>
        <Button
          type="button"
          disabled={!secret}
          onClick={async () => {
            if (!secret) {
              return
            }

            const [error] = await tryCatch(() => navigator.clipboard.writeText(secret))
            setCopyStatus(error ? 'failed' : 'copied')
          }}
        >
          {copyStatus === 'copied' ? 'Copied' : 'Copy token'}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
