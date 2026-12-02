import {
  type bundledOAuthStartSchema,
  upstreamOAuthCancelReceiptSchema,
  type upstreamOAuthCancelSchema,
  upstreamOAuthConfirmReceiptSchema,
  type upstreamOAuthConfirmSchema,
  upstreamOAuthDisconnectReceiptSchema,
  type upstreamOAuthGuidanceInputSchema,
  upstreamOAuthGuidanceReceiptSchema,
  upstreamOAuthStartReceiptSchema,
  type upstreamOAuthStartSchema,
} from '@patchbay/contracts'
import { mutationOptions } from '@tanstack/react-query'
import { type ConnectionWorkspace, workspaceConnectionMeta } from '../lib/connection-workspace'
import { upstreamOAuthRequest } from '../lib/upstream-oauth-client'
import { connectionMutations } from './connection-lifecycle'

export function start(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: ({ id, ...input }: typeof upstreamOAuthStartSchema._input) => {
      return upstreamOAuthRequest(id, '/start', upstreamOAuthStartReceiptSchema, input, scope)
    },
  })
}
export function confirm(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: ({ id, ...input }: typeof upstreamOAuthConfirmSchema._input) => {
      return upstreamOAuthRequest(id, '/confirm', upstreamOAuthConfirmReceiptSchema, input, scope)
    },
  })
}
export function cancel(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: ({ id, ...input }: typeof upstreamOAuthCancelSchema._input) => {
      return upstreamOAuthRequest(
        id,
        '/cancel',
        upstreamOAuthCancelReceiptSchema,

        input,
        scope,
      )
    },
  })
}
export function disconnect(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: ({ id, ...input }: typeof upstreamOAuthStartSchema._input) => {
      return upstreamOAuthRequest(
        id,
        '/disconnect',
        upstreamOAuthDisconnectReceiptSchema,
        input,
        scope,
      )
    },
  })
}

export function guidance(scope?: ConnectionWorkspace) {
  return mutationOptions({
    meta: workspaceConnectionMeta(scope),
    gcTime: 0,
    mutationFn: ({ id, ...input }: typeof upstreamOAuthGuidanceInputSchema._input) => {
      return upstreamOAuthRequest(id, '/guidance', upstreamOAuthGuidanceReceiptSchema, input, scope)
    },
  })
}

export function startBundled(scope?: ConnectionWorkspace) {
  return mutationOptions({
    meta: workspaceConnectionMeta(scope),
    gcTime: 0,
    mutationFn: ({ id, ...input }: typeof bundledOAuthStartSchema._input) => {
      return upstreamOAuthRequest(id, '/start', upstreamOAuthStartReceiptSchema, input, scope)
    },
  })
}
