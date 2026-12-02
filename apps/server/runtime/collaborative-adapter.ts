import type { HttpBindings } from '@hono/node-server'
import { getConnInfo } from '@hono/node-server/conninfo'
import {
  consumerInteractionIdSchema,
  consumerInteractionPath,
  githubAuthorizationSchema,
  invitationPath,
  type OperatorProofPurpose,
  workspaceIdSchema,
  workspaceInvitationIdSchema,
} from '@patchbay/contracts'
import {
  type CollaborativeAuthentication,
  type PostgresAuthentication,
  storageCapabilityUnavailable,
} from '@patchbay/services'
import { OperationError, tryCatch } from '@patchbay/utils'
import { Hono } from 'hono'
import { serialize } from 'hono/utils/cookie'
import { assertCollaborativeMutation } from './collaborative-request.js'

export function createCollaborativeAdapter(
  identity: CollaborativeAuthentication | PostgresAuthentication,
  configuredOrigin: string,
) {
  const origin = new URL(configuredOrigin)
  const secure = origin.protocol === 'https:'
  const { setupCookieName } = identity
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'Lax',
    secure,
    path: '/',
  } as const
  const app = new Hono<{ Bindings: HttpBindings }>()

  function requireWorkspaceAdministration() {
    if (!('removeMember' in identity.workspaces)) {
      throw storageCapabilityUnavailable()
    }

    return identity.workspaces
  }

  function assertMutation(headers: Headers) {
    assertCollaborativeMutation(headers, origin.origin)
  }

  function cookies(response: Response) {
    const headers = new Headers()
    for (const value of response.headers.getSetCookie()) {
      headers.append('Set-Cookie', value)
    }

    return headers
  }

  async function authorization(response: Response, setupBrowser?: string) {
    if (!response.ok) {
      throw new OperationError(
        'AUTH_UNAVAILABLE',
        'GitHub sign-in could not be started. Try again.',
      )
    }

    const body: unknown = await response.json()
    const redirect = githubAuthorizationSchema.parse(body)
    const headers = cookies(response)
    if (setupBrowser) {
      headers.append(
        'Set-Cookie',
        serialize(setupCookieName, setupBrowser, {
          ...cookieOptions,
          maxAge: 900,
        }),
      )
    }

    return Response.json(redirect, { headers })
  }

  async function mutationInput(request: Request) {
    assertMutation(request.headers)
    const [error, input] = await tryCatch((): Promise<unknown> => request.json())

    if (error) {
      throw new OperationError('INPUT_INVALID', 'Submit a JSON object.')
    }

    return input
  }

  function registerOperatorProofRoutes(purpose: OperatorProofPurpose, confirmPath: string) {
    app.post(`/api/identity/${purpose}`, async (c) => {
      const input = await mutationInput(c.req.raw)
      const peer = getConnInfo(c).remote.address ?? 'unknown'
      const started = await identity.startOperatorProof(purpose, input, c.req.raw.headers, peer)

      return authorization(started.response, started.browser)
    })
    app.post(confirmPath, async (c) => {
      const input = await mutationInput(c.req.raw)
      await identity.confirm(purpose, input, c.req.raw.headers)
      c.header('Set-Cookie', serialize(setupCookieName, '', { ...cookieOptions, maxAge: 0 }))

      return c.json({ success: true })
    })
  }
  if (identity.signupsEnabled === undefined) {
    registerOperatorProofRoutes('setup', '/api/identity/confirm-operator')
    registerOperatorProofRoutes('recovery', '/api/identity/confirm-recovery')

    app.patch('/api/installation/public-signup', async (c) => {
      const input = await mutationInput(c.req.raw)
      const settings = await identity.configurePublicSignup(input, c.req.raw.headers)

      return c.json(settings)
    })
  }

  app.post('/api/identity/account-invitations', async (c) => {
    const input = await mutationInput(c.req.raw)
    const invitation = await identity.issueAccountInvitation(input, c.req.raw.headers)
    return c.json(
      { ...invitation, url: new URL(invitationPath(invitation.invitationId), origin).href },
      201,
    )
  })

  app.post('/api/identity/login', async (c) => {
    assertMutation(c.req.raw.headers)
    const response = await identity.startLogin(c.req.raw.headers)

    return authorization(response)
  })
  app.post('/api/identity/invitation', async (c) => {
    const input = await mutationInput(c.req.raw)
    const response = await identity.startInvitationSignIn(input, c.req.raw.headers)

    return authorization(response)
  })
  app.get('/api/auth/callback/github', async (c) => {
    const response = await identity.callback(c.req.raw)
    const location = response.headers.get('location')
    const destination =
      location && URL.canParse(location, origin) ? new URL(location, origin) : null
    const headers = cookies(response)
    if (
      destination?.origin === origin.origin &&
      destination.pathname.startsWith('/oauth/interaction/')
    ) {
      const interaction = consumerInteractionIdSchema.safeParse(
        destination.pathname.slice('/oauth/interaction/'.length),
      )

      if (interaction.success) {
        const path = consumerInteractionPath(interaction.data)
        headers.set('Location', destination.search ? `${path}?github=failed` : path)

        return new Response(null, { status: 303, headers })
      }
    }
    if (destination?.origin === origin.origin && destination.pathname.startsWith('/invitations/')) {
      const invitation = workspaceInvitationIdSchema.safeParse({
        invitationId: destination.pathname.slice('/invitations/'.length),
      })

      if (invitation.success) {
        const path = invitationPath(invitation.data.invitationId)
        headers.set('Location', destination.search ? `${path}?github=failed` : path)

        return new Response(null, { status: 303, headers })
      }
    }
    const successful =
      destination?.origin === origin.origin &&
      (['/setup/confirm', '/recovery/confirm', '/workspaces', '/connections'].includes(
        destination.pathname,
      ) ||
        (destination.pathname.startsWith('/workspaces/') &&
          workspaceIdSchema.safeParse({ id: destination.pathname.slice('/workspaces/'.length) })
            .success)) &&
      !destination.search &&
      !destination.hash
    if (successful && destination) {
      headers.set('Location', destination.pathname)
    } else {
      const proofErrorPath =
        destination?.origin === origin.origin &&
        ['/setup', '/recovery'].includes(destination.pathname)
          ? destination.pathname
          : null
      const error =
        destination?.searchParams.get('error') === 'SIGNUP_CLOSED' ? 'signup-closed' : 'failed'
      headers.set(
        'Location',
        proofErrorPath ? `${proofErrorPath}?github=failed` : `/login?github=${error}`,
      )
    }

    return new Response(null, { status: 303, headers })
  })
  app.post('/api/identity/logout', async (c) => {
    assertMutation(c.req.raw.headers)
    const response = await identity.logout(c.req.raw.headers)

    if (!response.ok) {
      throw new OperationError('AUTH_UNAVAILABLE', 'Sign-out could not be confirmed. Try again.')
    }

    const headers = cookies(response)
    headers.append('Set-Cookie', serialize(setupCookieName, '', { ...cookieOptions, maxAge: 0 }))

    return Response.json({ success: true }, { headers })
  })

  app.get('/api/workspaces', async (c) => {
    const workspaces = await identity.workspaces.list(c.req.raw.headers)

    return c.json(workspaces)
  })
  app.post('/api/workspaces', async (c) => {
    const input = await mutationInput(c.req.raw)
    const workspace = await identity.workspaces.create(input, c.req.raw.headers)

    return c.json(workspace, 201)
  })
  app.get('/api/workspaces/:workspaceId', async (c) => {
    const workspace = await identity.workspaces.inspect(
      { id: c.req.param('workspaceId') },
      c.req.raw.headers,
    )

    return c.json(workspace)
  })
  app.get('/api/workspaces/:workspaceId/members', async (c) => {
    const members = await identity.workspaces.members(c.req.param('workspaceId'), c.req.raw.headers)

    return c.json(members)
  })
  app.delete('/api/workspaces/:workspaceId/members/:memberId', async (c) => {
    assertMutation(c.req.raw.headers)
    const removed = await requireWorkspaceAdministration().removeMember(
      {
        id: c.req.param('workspaceId'),
        memberId: c.req.param('memberId'),
      },
      c.req.raw.headers,
    )

    return c.json(removed)
  })
  app.patch('/api/workspaces/:workspaceId', async (c) => {
    const input = await mutationInput(c.req.raw)
    const workspace = await requireWorkspaceAdministration().rename(
      c.req.param('workspaceId'),
      input,
      c.req.raw.headers,
    )

    return c.json(workspace)
  })

  return app
}
