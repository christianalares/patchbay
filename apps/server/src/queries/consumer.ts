import { queryOptions } from '@tanstack/react-query'
import { unwrapOwnerResult } from '../lib/owner-client'
import { unwrapRequestResult } from '../lib/request-result'
import { type inputValidators, serverFns } from '../server-fns'
export function registrations() {
  return queryOptions({
    queryKey: ['consumer', 'registrations'],
    meta: { protected: true },
    retry: false,
    queryFn: async () => {
      const result = await serverFns.consumer.registrations()

      return unwrapOwnerResult(result)
    },
  })
}

export function personalAuthorizations(personalId: string) {
  return queryOptions({
    queryKey: ['consumer', personalId, 'authorizations'],
    meta: { protected: true },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.consumer.personalAuthorizations({
        data: { id: personalId },
        signal,
      })

      return unwrapRequestResult(result)
    },
  })
}

export function clientGrantEditor(
  target: typeof inputValidators.consumer.clientGrantEditor._input,
) {
  return queryOptions({
    queryKey: ['consumer', target.personalId, 'client-grants', target],
    meta: { protected: true },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.consumer.clientGrantEditor({ data: target, signal })

      return unwrapRequestResult(result)
    },
  })
}

export function personalClientLogo(personalId: string, authorizationId: string) {
  return queryOptions({
    queryKey: ['consumer', personalId, 'client-logo', authorizationId],
    staleTime: 60 * 60_000,
    meta: { protected: true },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.consumer.personalClientLogo({
        data: { personalId, authorizationId },
        signal,
      })

      return unwrapRequestResult(result)
    },
  })
}
