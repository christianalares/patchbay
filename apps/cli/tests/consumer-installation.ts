import type { createInstallation } from './installation.js'
import { expect } from './installation.js'
import { browserHeaders, identifier, login, password } from './management.js'

export async function consumerInstallation(
  installation: Awaited<ReturnType<typeof createInstallation>>,
  origin = installation.url,
  runtime: string[] = [],
  launcher?: string,
) {
  await installation.advanceClock(0)
  const ownerSetup = await installation.setupOwner(identifier, password, launcher)
  expect(ownerSetup.code).toBe(0)
  const serve = (nextLauncher?: string) => {
    return installation.serve(
      ['--origin', origin, '--dev-consumer-oauth', ...runtime],
      false,
      nextLauncher,
    )
  }
  const server = serve(launcher)
  await server.ready()
  const cookie = await login(origin)
  const headers = browserHeaders(origin, cookie)
  async function group(name: string) {
    const response = await fetch(`${origin}/api/management/v1/access-groups`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name }),
    })
    expect(response.status).toBe(200)
    const responseBody = await response.json()
    const saved = responseBody as {
      id: string
      revision: number
      generation: number
    }
    const reveal = await fetch(
      `${origin}/api/management/v1/access-groups/${saved.id}/enrollment/reveal`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ currentPassword: password }),
      },
    )
    expect(reveal.status).toBe(200)
    const responseBody2 = await reveal.json()
    const secret = responseBody2 as { enrollmentPassword: string }

    return {
      ...saved,
      password: secret.enrollmentPassword,
      resource: `${origin}/mcp/${saved.id}`,
    }
  }

  return {
    server,
    origin,
    serve,
    headers,
    cookie,
    group,
    async authorizations(id: string) {
      const response = await fetch(
        `${origin}/api/management/v1/access-groups/${id}/authorizations`,
        { headers },
      )
      expect(response.status).toBe(200)

      return response.json() as Promise<{ id: string; clientId: string; status: string }[]>
    },
  }
}

export function initialize(resource: string, token: string, origin?: string) {
  return fetch(resource, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      ...(origin === undefined ? {} : { Origin: origin }),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'Controlled client', version: '1.0' },
      },
    }),
  })
}
