import { workspaceIdSchema } from '@patchbay/contracts'
import {
  type PostgresInstallation,
  postgresGoogleOAuthCallbackPath,
  postgresSlackOAuthCallbackPath,
} from '@patchbay/services'
import { OperationError, tryCatch } from '@patchbay/utils'
import { type Context, Hono } from 'hono'
import { assertCollaborativeMutation } from './collaborative-request.js'
export function createPostgresUpstreamOAuthAdapter(
  installation: PostgresInstallation,
  identity: ReturnType<PostgresInstallation['authenticateCollaborative']>,
  origin: string,
) {
  const app = new Hono()
  const lifecycle = installation.upstreamOAuth
  const api = '/api/workspaces/:workspaceId'
  const callback = `${api}/upstream/oauth/callback/:binding` as const
  const connection = `${api}/connections/:id/oauth` as const
  const authorize = (c: Context, workspaceId: string, mutation = false) => {
    const { headers } = c.req.raw
    if (mutation) {
      assertCollaborativeMutation(headers, origin)
    }

    return identity.connectionAuthority(workspaceId, headers, personalWorkspace(headers))
  }

  app.get(callback, (c) => {
    const workspace = workspaceIdSchema.safeParse({ id: c.req.param('workspaceId') })
    return workspace.success
      ? callbackPage(c, `/workspaces/${workspace.data.id}/connections`)
      : c.notFound()
  })
  const sharedCallbacks = [postgresGoogleOAuthCallbackPath, postgresSlackOAuthCallbackPath]
  app.on('GET', sharedCallbacks, (c) => callbackPage(c, '/workspaces'))
  app.on(
    'POST',
    [`${callback}/complete`, ...sharedCallbacks.map((path) => `${path}/complete`)],
    async (c) => {
      assertCollaborativeMutation(c.req.raw.headers, origin)
      const input = await jsonInput(c.req.raw)
      const flows = flowBindings(c.req.header('cookie') ?? '')
      const callbackPath = c.req.path.slice(0, -'/complete'.length)
      return c.json(
        await lifecycle.complete(
          (workspaceId) => authorize(c, workspaceId),
          origin,
          callbackPath,
          flows,
          input,
        ),
      )
    },
  )
  app.get(connection, async (c) => {
    const authority = await authorize(c, c.req.param('workspaceId'))
    return c.json(await lifecycle.status(authority, c.req.param('id'), origin))
  })
  app.get(`${connection}/attempts/:attemptId`, async (c) => {
    const authority = await authorize(c, c.req.param('workspaceId'))
    const flows = flowBindings(c.req.header('cookie') ?? '')
    return c.json(
      await lifecycle.preview(authority, c.req.param('id'), c.req.param('attemptId'), flows),
    )
  })
  app.post(`${connection}/:operation`, async (c) => {
    const authority = await authorize(c, c.req.param('workspaceId'), true)
    const input = await jsonInput(c.req.raw)
    const data = {
      ...(typeof input === 'object' && input !== null ? input : {}),
      id: c.req.param('id'),
    }
    const flows = flowBindings(c.req.header('cookie') ?? '')

    switch (c.req.param('operation')) {
      case 'start': {
        const result = await lifecycle.start(authority, origin, data)
        setFlowCookie(c, origin, result)
        return c.json(result.receipt)
      }
      case 'confirm':
        return c.json(await lifecycle.confirm(authority, flows, data))
      case 'cancel':
        return c.json(await lifecycle.cancel(authority, flows, data))
      case 'disconnect':
        return c.json(await lifecycle.disconnect(authority, data))
      default:
        throw new OperationError('INPUT_INVALID', 'Choose a supported upstream OAuth operation.')
    }
  })

  return app
}

function setFlowCookie(
  c: Context,
  origin: string,
  result: { receipt: { attemptId: string }; flowProof: string },
) {
  c.header(
    'Set-Cookie',
    `${flowCookiePrefix}${result.receipt.attemptId}=${result.flowProof}; HttpOnly; SameSite=Lax; Path=/api/; Max-Age=600${origin.startsWith('https:') ? '; Secure' : ''}`,
  )
}

function callbackPage(c: Context, returnPath: string) {
  c.header(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  )
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')

  return c.html(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Complete upstream authorization</title><body><h1>Upstream authorization</h1><p id="status">Completing authorization…</p><a href="${returnPath}">Return to Connections</a><script>const query=location.search;history.replaceState(null,'',location.pathname);const status=document.getElementById('status');if(query.length>8192){status.textContent='Authorization failed. Start again from Connections.';}else{fetch(location.pathname+'/complete',{method:'POST',headers:{'Content-Type':'application/json','X-Patchbay-Request':'1'},body:JSON.stringify({query})}).then(async r=>{if(!r.ok)throw new Error();const p=await r.json();location.replace(p.workspaceId?'/workspaces/'+encodeURIComponent(p.workspaceId)+'/connections/'+encodeURIComponent(p.connectionId)+'/authentication?upstreamAttempt='+encodeURIComponent(p.attemptId):'/connections?upstreamAttempt='+encodeURIComponent(p.attemptId)+'&connection='+encodeURIComponent(p.connectionId)+(p.catalogUpdateId?'&catalogUpdate='+encodeURIComponent(p.catalogUpdateId):''));}).catch(()=>{status.textContent='Authorization could not be completed. Return to Connections and start again. Previous working credentials remain in place.';});}</script></body></html>`,
  )
}

function personalWorkspace(headers: Headers) {
  return headers.get('X-Patchbay-Personal-Workspace') ?? undefined
}

async function jsonInput(request: Request) {
  const [error, input] = await tryCatch((): Promise<unknown> => {
    return request.json()
  })

  if (error) {
    throw new OperationError('INPUT_INVALID', 'Submit a valid JSON object.')
  }

  return input
}

const flowCookiePrefix = 'patchbay-upstream-'
export function flowBindings(header: string) {
  const bindings = new Map<string, string[]>()
  for (const entry of header.split(';')) {
    const delimiter = entry.indexOf('=')
    const name = entry.slice(0, delimiter).trim()

    if (delimiter < 0 || !name.startsWith(flowCookiePrefix)) {
      continue
    }

    const attemptId = name.slice(flowCookiePrefix.length)
    const values = bindings.get(attemptId) ?? []
    values.push(entry.slice(delimiter + 1).trim())
    bindings.set(attemptId, values)
  }

  return bindings
}
