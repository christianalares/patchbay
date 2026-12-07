import { randomBytes } from 'node:crypto'
import { githubAuthorizationSchema } from '@patchbay/contracts'
import type { CollaborativeAuthentication } from '@patchbay/services'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import type Provider from 'oidc-provider'
import { z } from 'zod'
import { assertCollaborativeMutation } from './collaborative-request.js'
import {
  consumerInteractionContentSecurityPolicy,
  consumerInteractionDocument,
} from './consumer-interaction-view.js'
import type { UserClients } from './consumer-profile.js'

const nonceInput = z.strictObject({ nonce: z.string() })
const approvalInput = nonceInput.extend({ toolChoices: z.unknown() })
const personalInteractionPath =
  /^\/interaction\/([A-Za-z0-9_-]{16,128})(?:\/(sign-in|approve|cancel|logo))?$/

export function isPersonalConsentApproval(path: string) {
  return personalInteractionPath.exec(path)?.[2] === 'approve'
}
const interactionState = nonceInput.extend({
  userId: z.string().optional(),
  sessionId: z.string().optional(),
  done: z.boolean(),
})

export function personalConsumerInteractions(
  provider: Provider,
  service: UserClients,
  identity: Pick<CollaborativeAuthentication, 'clientSession' | 'startConsumerSignIn'>,
  origin: string,
  canonicalResource: string,
  body: (request: import('node:http').IncomingMessage) => unknown,
): Parameters<Provider['use']>[0] {
  return async (ctx, next) => {
    const match = personalInteractionPath.exec(ctx.path)

    if (!match) {
      await next()

      return
    }

    const [, id = '', action] = match
    const details = await provider.interactionDetails(ctx.req, ctx.res)
    const { client_id: clientId, redirect_uri: redirect, resource } = details.params

    if (
      details.uid !== id ||
      resource !== canonicalResource ||
      typeof clientId !== 'string' ||
      typeof redirect !== 'string'
    ) {
      throw unavailable()
    }

    const headers = new Headers()
    for (const [name, value] of Object.entries(ctx.req.headers)) {
      if (typeof value === 'string') {
        headers.set(name, value)
      }
    }
    const user = await identity.clientSession(headers)
    const accountId = user && service.account(user.userId)
    const stored = await service.records.get('PersonalInteraction', id)
    const state = stored && interactionState.parse(stored)

    if (state?.done) {
      throw unavailable()
    }

    const sessionChanged =
      state?.sessionId && (state.sessionId !== user?.sessionId || state.userId !== user?.userId)

    if (!action && ctx.method === 'GET') {
      if (!sessionChanged && accountId && details.prompt.name === 'login') {
        await provider.interactionFinished(
          ctx.req,
          ctx.res,
          {
            login: { accountId, remember: false },
          },
          { mergeWithLastSubmission: false },
        )
        ctx.respond = false

        return
      }

      if (
        !sessionChanged &&
        user &&
        (details.prompt.name !== 'consent' || details.session?.accountId !== accountId)
      ) {
        throw unavailable()
      }

      const client = await provider.Client.find(clientId)

      if (!client) {
        throw unavailable()
      }

      const consent = state?.sessionId
        ? state
        : {
            nonce: state?.nonce ?? randomBytes(32).toString('base64url'),
            userId: user?.userId,
            sessionId: user?.sessionId,
            done: false,
          }
      if (!state || (!state.sessionId && user)) {
        const seconds = Math.max(0, (details.exp ?? 0) - Math.floor(Date.now() / 1000))
        await service.records.set('PersonalInteraction', id, consent, seconds)
      }
      ctx.type = 'html'
      ctx.set('Content-Security-Policy', consumerInteractionContentSecurityPolicy)
      const boot = {
        uid: id,
        nonce: consent.nonce,
        githubLogin: sessionChanged ? null : (user?.githubLogin ?? null),
        signInError: ctx.query.github === 'failed',
        clientName: client.clientName ?? clientId,
        redirectHost: redirect,
        loopback: ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(redirect).hostname),
        resource,
        refresh: client.grantTypeAllowed('refresh_token'),
      }

      if (user && !sessionChanged) {
        const connections = await service.consentConnections(user.userId, user.sessionId)
        ctx.body = consumerInteractionDocument({ ...boot, stage: 'personal-consent', connections })
      } else {
        ctx.body = consumerInteractionDocument({
          ...boot,
          stage: sessionChanged ? 'restart' : 'sign-in',
        })
      }

      return
    }

    if (ctx.method !== 'POST' || !action) {
      throw unavailable()
    }

    const [boundaryError] = await tryCatch(() => assertCollaborativeMutation(headers, origin))
    const input = (action === 'approve' ? approvalInput : nonceInput).safeParse(body(ctx.req))

    if (boundaryError || !state || !input.success || input.data.nonce !== state.nonce) {
      ctx.status = 403
      ctx.body = {
        error: {
          code: 'FORBIDDEN',
          message: "Use this browser's same-origin authorization page.",
        },
      }

      return
    }

    if (action === 'logo') {
      if (sessionChanged) {
        throw unavailable()
      }

      ctx.state.logoRegistration = (await service.records.get('Client', clientId)) ?? null

      return
    }

    if (action === 'sign-in') {
      if (state.sessionId || user) {
        throw unavailable()
      }

      const response = await identity.startConsumerSignIn(headers, id)

      if (!response.ok) {
        throw unavailable()
      }

      const payload: unknown = await response.json()
      ctx.set('Set-Cookie', response.headers.getSetCookie())
      ctx.body = githubAuthorizationSchema.parse(payload)

      return
    }

    if (action === 'cancel') {
      await service.records.set('PersonalInteraction', id, { ...state, done: true }, 600)
      const location = await provider.interactionResult(
        ctx.req,
        ctx.res,
        {
          error: 'access_denied',
          error_description: 'Authorization was cancelled.',
        },
        { mergeWithLastSubmission: false },
      )
      ctx.body = { location }

      return
    }

    if (
      !user ||
      !accountId ||
      state.sessionId !== user.sessionId ||
      state.userId !== user.userId ||
      details.prompt.name !== 'consent' ||
      details.session?.accountId !== accountId
    ) {
      ctx.status = 403
      ctx.body = {
        error: {
          code: 'FORBIDDEN',
          message: 'Sign in with GitHub and start authorization again.',
        },
      }

      return
    }

    const client = await provider.Client.find(clientId)

    if (!client) {
      throw unavailable()
    }

    const toolChoices = 'toolChoices' in input.data ? input.data.toolChoices : undefined
    const grant = new provider.Grant({ clientId, accountId })
    grant.addResourceScope(resource, 'mcp')
    grant.addOIDCScope('mcp')
    if (
      typeof details.params.scope === 'string' &&
      details.params.scope.split(' ').includes('offline_access')
    ) {
      grant.addOIDCScope('offline_access')
    }
    const grantId = await grant.save()
    const [error, location] = await tryCatch(async () => {
      await service.createAuthorization({
        id: grantId,
        userId: user.userId,
        sessionId: user.sessionId,
        clientId,
        resource,
        label: client.clientName ?? clientId,
        toolChoices,
      })
      await service.records.set('PersonalInteraction', id, { ...state, done: true }, 600)

      return provider.interactionResult(
        ctx.req,
        ctx.res,
        {
          consent: { grantId },
        },
        { mergeWithLastSubmission: true },
      )
    })

    if (error) {
      await service.revoke(grantId)

      if (isOperationError(error) && error.code === 'CLIENT_CONSENT_TOOLS_CHANGED') {
        ctx.status = 409
        ctx.body = { error: { code: error.code, message: error.message } }

        return
      }

      throw error
    }

    ctx.body = { location }
  }
}

function unavailable() {
  return new OperationError('INVALID_ENROLLMENT', 'Start client authorization again.')
}
