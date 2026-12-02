import {
  githubAuthorizationSchema,
  type invitationManagementActionSchema,
  type invitationManagementScopeSchema,
  type workspaceInvitationAcceptSchema,
  type workspaceInvitationFormSchema,
  type workspaceInvitationIdSchema,
} from '@patchbay/contracts'
import { mutationOptions } from '@tanstack/react-query'
import type { CustomFetch } from '@tanstack/react-start'
import type { z } from 'zod'
import { type ConnectionWorkspace, workspaceConnectionMeta } from '../lib/connection-workspace'
import { postIdentity } from '../lib/identity-request'
import { RequestResultError, unwrapRequestResult } from '../lib/request-result'
import { queryOptions } from '../queries'
import { serverFns } from '../server-fns'

const headers = { 'X-Patchbay-Request': '1' }

const fetchInvitation: CustomFetch = async (url, init) => {
  const response = await fetch(url, init)

  if (response.status === 413) {
    throw new RequestResultError(
      'INVITATION_TOO_LARGE',
      'This invitation is too large. Select fewer tools or Connections and try again.',
    )
  }

  return response
}

export function issue(scope: ConnectionWorkspace) {
  return mutationOptions({
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: z.input<typeof workspaceInvitationFormSchema>) => {
      const result = await serverFns.invitations.issue({
        data: { ...input, ...scope },
        headers,
        fetch: fetchInvitation,
      })

      return unwrapRequestResult(result)
    },
    onSuccess(_result, _input, _mutation, { client }) {
      return client.invalidateQueries(
        queryOptions.invitations.list({ kind: 'workspace', ...scope }),
      )
    },
    onError(error, _input, _result, { client }) {
      if (error instanceof RequestResultError && error.code === 'TOOL_POLICY_CHANGED') {
        return client.invalidateQueries(queryOptions.connections.list(scope))
      }
    },
  })
}

export function signIn() {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof workspaceInvitationIdSchema>) => {
      const body = await postIdentity('invitation', input)

      return githubAuthorizationSchema.parse(body)
    },
  })
}

export function accept() {
  return mutationOptions({
    mutationFn: async (data: z.input<typeof workspaceInvitationAcceptSchema>) => {
      const result = await serverFns.invitations.accept({ data, headers })

      return unwrapRequestResult(result)
    },
  })
}

export function manage(scope: typeof invitationManagementScopeSchema._output) {
  const { kind: _kind, ...workspace } = scope

  return mutationOptions({
    meta: {
      protected: true,
      ...workspaceConnectionMeta('workspaceId' in workspace ? workspace : undefined),
    },
    mutationFn: async (
      input: Pick<typeof invitationManagementActionSchema._input, 'invitationId' | 'action'>,
    ) => {
      const response = await serverFns.invitations.manage({ data: { scope, ...input }, headers })

      return unwrapRequestResult(response)
    },
    onSettled(_result, _error, _input, _mutation, { client }) {
      return client.invalidateQueries(queryOptions.invitations.list(scope))
    },
  })
}
