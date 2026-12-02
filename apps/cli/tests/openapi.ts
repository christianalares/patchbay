import { once } from 'node:events'
import { createServer } from 'node:http'
import { gzipSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { controlledClient } from './consumer-client.js'
import { consumerInstallation } from './consumer-installation.js'
import { expect } from './installation.js'
import { visitWorkspaceAppSetup } from './workspace-navigation.js'

export const triggerListRunsTool = JSON.stringify(['openapi', 'GET', '/api/v1/runs'])

export async function connectTriggerDev(page: Page, workspaceUrl: string, key: string) {
  await visitWorkspaceAppSetup(page, workspaceUrl, 'Trigger.dev')
  await expect(page.getByRole('heading', { name: 'Connect Trigger.dev' })).toBeVisible()
  await page.getByLabel('API key', { exact: true }).fill(key)
  await page.getByRole('button', { name: 'Save Connection', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Trigger.dev', exact: true })).toBeVisible()
  return new URL(page.url()).pathname
}

export async function openapiFixture() {
  const requests: {
    method: string
    url: string
    headers: import('node:http').IncomingHttpHeaders
    body: string
  }[] = []
  const controls = {
    status: 200,
    media: 'application/json',
    body: '{"id":"answer","value":"useful-result-canary"}',
    hold: false,
    encoding: '',
  }
  const held: (() => void)[] = []
  let aborted = 0
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) {
      body += chunk
    }
    response.on('close', () => {
      if (!response.writableEnded) {
        aborted += 1
      }
    })
    requests.push({
      method: request.method ?? 'GET',
      url: request.url ?? '',
      headers: request.headers,
      body,
    })
    if (controls.hold) {
      await new Promise<void>((resolve) => {
        held.push(resolve)
      })
    }
    response
      .writeHead(controls.status, {
        'Content-Type': controls.media,
        'Set-Cookie': 'response-cookie-secret-canary',
        ...(controls.encoding ? { 'Content-Encoding': controls.encoding } : {}),
      })
      .end(controls.encoding === 'gzip' ? gzipSync(controls.body) : controls.body)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()

  if (!address || typeof address === 'string') {
    throw new Error('Missing fixture address')
  }

  return {
    endpoint: `http://127.0.0.1:${address.port}/api/v1`,
    requests,
    controls,
    aborted: () => aborted,
    release() {
      for (const release of held.splice(0)) {
        release()
      }
    },
    async close() {
      this.release()
      server.closeAllConnections()
      server.close()
      await once(server, 'close')
    },
  }
}

export function description(endpoint: string) {
  return {
    openapi: '3.1.1',
    info: { title: 'Controlled API', version: '1' },
    servers: [{ url: endpoint }],
    paths: {
      '/items/{id}': {
        get: {
          operationId: 'readItem',
          description: 'Read one controlled item',
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              style: 'simple',
              explode: false,
              schema: { type: 'string', minLength: 1 },
            },
          ],
          responses: {
            '200': {
              description: 'Item',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['id', 'value'],
                    properties: {
                      id: { type: 'string' },
                      value: { type: 'string' },
                    },
                    additionalProperties: false,
                  },
                },
              },
            },
          },
        },
      },
    },
  }
}

export async function openapiHarness(
  installation: Parameters<typeof consumerInstallation>[0],
  page: Parameters<Awaited<ReturnType<typeof controlledClient>>['enroll']>[0],
) {
  const upstream = await openapiFixture()
  const app = await consumerInstallation(installation)
  const client = await controlledClient(installation.url)
  async function request(path: string, method = 'GET', input?: unknown) {
    const response = await fetch(`${installation.url}/api/management/v1/${path}`, {
      method,
      headers: app.headers,
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    })
    const body = await response.json()

    return { status: response.status, body }
  }
  async function rpc(name: string, args: unknown = {}) {
    const response = await fetch(group.resource, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${tokens.access_token}`,
        'MCP-Protocol-Version': '2025-06-18',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    })
    expect(response.status).toBe(200)
    const text = await response.text()
    const payload = response.headers.get('content-type')?.includes('text/event-stream')
      ? text
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5))
          .join('\n')
      : text

    return JSON.parse(payload)
  }
  const created = await request('connections', 'POST', {
    name: 'OpenAPI Work',
    providerName: 'Controlled API',
    adapter: 'openapi',
    endpoint: upstream.endpoint,
    network: 'internal',
    allowPlaintextCredentials: false,
    protocolVersion: '2026-07-28',
    credential: { type: 'none' },
  })
  expect(created.status, JSON.stringify(created.body)).toBe(200)
  let work = created.body
  async function upload(document: string) {
    const response = await fetch(
      `${installation.url}/api/management/v1/connections/${work.id}/openapi?revision=${work.revision}`,
      { method: 'PUT', headers: app.headers, body: document },
    )
    const body = await response.json()
    if (response.status === 200) {
      work = body
    }

    return { status: response.status, body }
  }
  const imported = await upload(JSON.stringify(description(upstream.endpoint)))
  expect(imported.status, JSON.stringify(imported.body)).toBe(200)
  const group = await app.group('OpenAPI users')
  const granted = await request(`access-groups/${group.id}/grants/${work.id}`, 'PUT', {
    revision: group.revision,
    mode: 'all',
  })
  expect(granted.status).toBe(200)
  const tokens = await client.enroll(page, group.resource, group.password)

  return {
    ...app,
    upstream,
    client,
    group,
    tokens,
    request,
    rpc,
    upload,
    work: () => work,
    async item() {
      const result = await rpc('patchbay.search', { connectionId: work.id })
      expect(result.result, JSON.stringify(result)).toBeDefined()

      return result.result.structuredContent.items[0]
    },
    call(
      item: { toolId: string; definitionFingerprint: string },
      args: unknown = { path: { id: 'answer' } },
    ) {
      return rpc('patchbay.call', {
        connectionId: work.id,
        toolId: item.toolId,
        definitionFingerprint: item.definitionFingerprint,
        arguments: args,
      })
    },
    async close() {
      await client.close()
      await upstream.close()
    },
  }
}
