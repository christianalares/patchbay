import { once } from 'node:events'
import { createServer } from 'node:http'
import { gzipSync } from 'node:zlib'
import type { Page } from '@playwright/test'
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
