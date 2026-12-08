import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import { RequestResultError } from '../../lib/request-result'
import { mutationOptions } from '../../mutations'
import { modals } from '../../overlays'
import { queryOptions } from '../../queries'
import { ClientGrantForm } from '../forms/client-grant-form'
import { Button } from '../ui/button'
import { DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import {
  type ClientGrantRow,
  type ClientGrantTarget,
  clientGrantAccessDenied,
  clientGrantWorkspaceLabel,
} from './client-grant-data'
import { PersonalClientLabel } from './personal-client-label'

function closeEditGrant() {
  modals.popModal('editClientGrant')
}

export function EditClientGrant({
  target,
  draft,
  onBack,
  onClose = closeEditGrant,
}: {
  target: ClientGrantTarget
  draft: ClientGrantRow
  onBack?: () => void
  onClose?: () => void
}) {
  const formId = useId()
  const [pinnedTools, setPinnedTools] = useState(draft.connection.tools)
  const [selection, setSelection] = useState<string[]>([])
  const access = useQuery({
    ...queryOptions.consumer.clientGrantEditor(target),
    refetchOnMount: false,
  })
  const save = useMutation(mutationOptions.consumer.saveClientGrant())
  const accessDenied = clientGrantAccessDenied(access.error)
  const client = access.data?.clients.find(({ id }) => id === draft.client.id)
  const grantVisible = client?.grants.some(
    ({ connectionId }) => connectionId === draft.connection.id,
  )
  const connection =
    !accessDenied && grantVisible
      ? access.data?.connections.find(({ id }) => id === draft.connection.id)
      : undefined
  const revisions = new Map(pinnedTools.map(({ id, revision }) => [id, revision]))
  const tools = connection?.tools.flatMap((tool) => {
    const revision = revisions.get(tool.id)

    return revision === undefined ? [] : [{ ...tool, revision }]
  })

  if (tools && tools.length < pinnedTools.length) {
    // Drop withdrawn choices while preserving the original write revisions.
    setPinnedTools(tools)
  }

  const unavailable = accessDenied || (!!access.data && !tools?.length)
  useEffect(() => {
    if (unavailable) {
      onClose()
    }
  }, [unavailable, onClose])

  if (!connection || !tools?.length) {
    return null
  }

  const selectedIds = new Set(selection)
  const adding = onBack !== undefined
  const selectedCount = tools.filter(({ id }) => selectedIds.has(id)).length
  const selectionError =
    save.error instanceof RequestResultError &&
    ['CLIENT_CONSENT_TOOLS_CHANGED', 'CLIENT_GRANT_CHANGED', 'CLIENT_GRANT_LIMIT'].includes(
      save.error.code,
    )
      ? save.error.message
      : undefined

  return (
    <DialogContent
      className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-lg"
      showCloseButton={!save.isPending}
    >
      <DialogHeader>
        <DialogTitle className="flex flex-wrap items-center gap-x-1.5 gap-y-1 pr-7">
          {adding ? 'Grant tools to' : 'Edit grant for'}
          <PersonalClientLabel
            personalId={target.personalId}
            authorization={client ?? draft.client}
            wrap
          />
        </DialogTitle>
      </DialogHeader>
      <div className="-mx-6 overflow-y-auto px-6 py-1">
        <ClientGrantForm
          id={formId}
          connection={{ ...connection, tools }}
          selected={draft.grant.selected}
          pending={save.isPending}
          error={selectionError ? undefined : save.error?.message}
          selectionError={selectionError}
          onSelectionChange={adding ? setSelection : undefined}
          onSubmit={({ changes }) => {
            const { connectionId, revision, memberId } = draft.grant
            save.mutate(
              {
                personalId: target.personalId,
                authorizationId: draft.client.id,
                connectionId,
                revision,
                memberId,
                changes,
              },
              {
                onSuccess: onClose,
                onError: async (error) => {
                  if (clientGrantAccessDenied(error)) {
                    onClose()
                    void access.refetch()
                  } else if (error instanceof RequestResultError) {
                    if (error.code === 'CLIENT_CONSENT_TOOLS_CHANGED') {
                      const refreshed = await access.refetch()
                      if (refreshed.isError) {
                        onClose()
                      }
                    } else if (error.code === 'CLIENT_GRANT_CHANGED') {
                      void access.refetch()
                    }
                  }
                },
              },
            )
          }}
        />
      </div>
      <DialogFooter className="sm:flex-wrap">
        {onBack && (
          <Button
            type="button"
            variant="outline"
            className="sm:mr-auto"
            disabled={save.isPending}
            onClick={onBack}
          >
            Back
          </Button>
        )}
        {save.error && (
          <Button
            type="button"
            variant="outline"
            disabled={save.isPending}
            onClick={() => {
              onClose()
              void access.refetch()
            }}
          >
            Discard draft and refresh access
          </Button>
        )}
        <DialogClose render={<Button variant="outline" disabled={save.isPending} />}>
          Cancel
        </DialogClose>
        <Button
          type="submit"
          form={formId}
          disabled={save.isPending || (adding && selectedCount === 0)}
        >
          {save.isPending
            ? 'Saving…'
            : adding
              ? `Grant ${selectedCount ? `${selectedCount} ` : ''}${selectedCount === 1 ? 'tool' : 'tools'} in ${clientGrantWorkspaceLabel(connection.workspaceName)}`
              : 'Save grant'}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
