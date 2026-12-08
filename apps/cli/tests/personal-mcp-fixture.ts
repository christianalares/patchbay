import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import type { Page } from '@playwright/test'
import { controlledClient } from './consumer-client.js'
import { finishWorkspaceInvitation, type friend, githubFixture } from './github-fixture.js'
import { type createInstallation, expect } from './installation.js'
import { readInvitationLink, selectInvitationRole } from './invitation-controls.js'
import { type RetainedClientStore, retainClientAuthorization } from './retained-client-fixture.js'
import type { createTlsProxy } from './tls-proxy.js'
import { upstreamFixture } from './upstream.js'
import { visitPersonalWorkspace, visitWorkspaceDirectory } from './workspace-navigation.js'

export function workspaceConnectionSettings(name: string, secret: string) {
  return {
    name,
    providerName: name,
    endpoint: 'https://mcp.notion.com/mcp',
    network: 'public',
    allowPlaintextCredentials: false,
    protocolVersion: '2026-07-28',
    credential: { type: 'bearer', secret },
  }
}

export async function createGrantStudio(page: Page, name = 'Grant Studio') {
  await visitWorkspaceDirectory(page)
  await page.getByRole('link', { name: 'Create Shared Workspace' }).click()
  await page.getByLabel('Workspace name').fill(name)
  await page.getByRole('button', { name: 'Create Shared Workspace' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()

  return new URL(page.url()).pathname
}

export async function joinGrantStudio(
  inviter: Page,
  invitee: Page,
  github: Awaited<ReturnType<typeof githubFixture>>,
  account: typeof friend,
  role: 'Workspace Admin' | 'Workspace Member',
  studio: string,
  { retainedDashboard = false }: { retainedDashboard?: boolean } = {},
) {
  await inviter.getByRole(retainedDashboard ? 'link' : 'button', { name: 'Invite member' }).click()
  await inviter.getByLabel('Recipient email').fill(account.email)
  if (retainedDashboard) {
    await inviter.getByRole('radio', { name: role, exact: true }).check()
  } else {
    await selectInvitationRole(inviter, role)
  }
  await inviter.getByRole('button', { name: 'Create invitation' }).click()
  const invitationUrl = retainedDashboard
    ? await inviter.getByRole('textbox', { name: 'Invitation link' }).inputValue()
    : await readInvitationLink(inviter)
  github.select(account)
  await invitee.goto(invitationUrl)
  await invitee.getByRole('button', { name: 'Continue with GitHub' }).click()
  await finishWorkspaceInvitation(invitee, studio)
}

export async function assertToolDenied(mcp: Client, target: Awaited<ReturnType<typeof findTool>>) {
  const { connectionId, toolId } = target
  await expect(
    mcp.callTool({
      name: 'patchbay.describe',
      arguments: { connectionId, toolId },
    }),
  ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
  await expect(
    mcp.callTool({
      name: 'patchbay.call',
      arguments: { ...target, arguments: {} },
    }),
  ).rejects.toMatchObject({ data: { code: 'TOOL_UNAVAILABLE' } })
}

export async function personalInstallation(
  installation: Awaited<ReturnType<typeof createInstallation>>,
  {
    proxy,
    launcher,
    preload,
  }: {
    proxy?: Awaited<ReturnType<typeof createTlsProxy>>
    launcher?: string
    preload?: string
  } = {},
) {
  const origin = proxy?.origin ?? installation.url
  const output = join(installation.directory, 'setup-code')
  const setup = await installation
    .launch(
      ['operator', 'setup', '--data-dir', installation.dataDir, '--output', output],
      false,
      undefined,
      {},
      launcher,
    )
    .result()
  expect(setup.code, setup.stderr).toBe(0)
  const signup = await installation
    .launch(
      ['operator', 'signup', '--data-dir', installation.dataDir, '--public-signup', 'on'],
      false,
      undefined,
      {},
      launcher,
    )
    .result()
  expect(signup.code, signup.stderr).toBe(0)
  const github = await githubFixture(origin)
  const upstream = await upstreamFixture()
  const notionTransport = fileURLToPath(new URL('./fixtures/notion-transport.mjs', import.meta.url))
  const serve = (
    launcher?: string,
    dataDir = installation.dataDir,
    environment: Record<string, string> = {},
  ) => {
    return installation.launch(
      [
        'serve',
        '--data-dir',
        dataDir,
        '--port',
        String(installation.port),
        '--origin',
        origin,
        ...(proxy ? [] : ['--dev-consumer-oauth']),
      ],
      false,
      undefined,
      {
        ...github.environment,
        NODE_OPTIONS: `${github.environment.NODE_OPTIONS} --import ${notionTransport}${preload ? ` --import ${preload}` : ''}`,
        PATCHBAY_TEST_NOTION_ORIGIN: new URL(upstream.endpoint).origin,
        ...environment,
      },
      launcher,
    )
  }
  let server = serve(launcher)
  async function ready() {
    if (!proxy) {
      await server.ready()

      return
    }

    await expect
      .poll(async () => {
        const response = await proxy.request('/health/ready')

        return response.status
      })
      .toBe(200)
  }
  await ready()
  const headers = {
    Origin: origin,
    'Content-Type': 'application/json',
    'X-Patchbay-Request': '1',
  }

  return {
    github,
    upstream,
    headers,
    async claim(page: Page, setupFile = output) {
      await github.intercept(page.context())
      await page.goto(`${origin}/setup`)
      const code = await readFile(setupFile, 'utf8')
      await page.getByLabel('Setup code', { exact: true }).fill(code.trim())
      await page.getByRole('button', { name: 'Continue with GitHub' }).click()
      await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
      await visitPersonalWorkspace(page)
    },
    async connect(page: Page, workspace: string, name: string, secret: string) {
      const response = await page.request.post(`${origin}/api${workspace}/connections`, {
        headers,
        data: workspaceConnectionSettings(name, secret),
      })
      expect(response.status(), await response.text()).toBe(201)
      const { id, revision } = await response.json()

      return {
        connectionId: String(id),
        revision: Number(revision),
        url: `${origin}/api${workspace}/connections/${id}`,
      }
    },
    async probe(page: Page, connection: { url: string }) {
      const response = await page.request.post(`${connection.url}/probe`, { headers })
      expect(response.ok(), await response.text()).toBe(true)
    },
    stop: () => server.stop(),
    start(nextLauncher?: string, dataDir?: string, environment?: Record<string, string>) {
      server = serve(nextLauncher, dataDir, environment)

      return server
    },
    async restart(beforeStart?: () => void) {
      await server.stop()
      beforeStart?.()
      server = serve()
      await ready()
    },
    async close() {
      await github.close()
      await upstream.close()
    },
  }
}

export async function delegate(
  page: Page,
  client: Awaited<ReturnType<typeof controlledClient>>,
  resource: string,
  signIn = false,
  chooseTools?: (page: Page) => Promise<void>,
) {
  const request = client.authorization(resource)
  await page.goto(request.url)
  if (signIn) {
    await page.getByRole('button', { name: 'Sign in with GitHub' }).click()
  }
  await chooseTools?.(page)
  await page.getByRole('button', { name: 'Authorize client', exact: true }).click()

  return exchangeDelegation(page, client, request)
}

export async function exchangeDelegation(
  page: Page,
  client: Awaited<ReturnType<typeof controlledClient>>,
  request: ReturnType<Awaited<ReturnType<typeof controlledClient>>['authorization']>,
) {
  await expect(page.getByRole('heading', { name: 'Client callback received' })).toBeVisible()
  const callback = client.callbacks.at(-1)
  expect(callback?.searchParams.get('state')).toBe(request.state)
  expect(callback?.searchParams.get('iss')).toBe(`${new URL(request.url).origin}/oauth`)
  const response = await client.exchange(
    callback?.searchParams.get('code') ?? '',
    request.verifier,
    request.resource,
  )
  expect(response.status, await response.clone().text()).toBe(200)

  return (await response.json()) as {
    access_token: string
    refresh_token: string
    expires_in: number
  }
}

export async function openConsentConnection(page: Page, connectionName: string) {
  const connection = page.getByRole('group', { name: connectionName, exact: true })
  await expect(connection).toBeVisible()
  const collapsed = connection.getByRole('button', { expanded: false })
  const collapsedCount = await collapsed.count()

  if (collapsedCount > 0) {
    await collapsed.click()
  }

  return connection
}

export async function selectConsentTool(page: Page, connectionName: string, toolName: string) {
  const connection = await openConsentConnection(page, connectionName)
  const search = connection.getByRole('searchbox')
  const searchCount = await search.count()

  if (searchCount > 0) {
    await search.fill(toolName)
  }

  await connection.getByRole('checkbox', { name: toolName, exact: true }).check()
}

export async function delegateRetained(
  page: Page,
  client: Awaited<ReturnType<typeof controlledClient>>,
  resource: string,
  store: RetainedClientStore,
  signIn = false,
) {
  const tokens = await delegate(page, client, resource, signIn)
  await retainClientAuthorization(store, client.id)

  return tokens
}

export function personalClient(origin: string, name?: string) {
  return controlledClient(origin, name, 'none', true, 'mcp', fetch, 'localhost')
}

export async function connectMcp(resource: string, token: string) {
  const client = new Client({ name: 'Personal MCP fixture', version: '1' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(resource), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  )

  return client
}

export async function findOnlyTool(client: Client, connection: { connectionId: string }) {
  const result = await client.callTool({
    name: 'patchbay.search',
    arguments: {},
  })
  expect(result.structuredContent).toMatchObject({
    items: [{ connectionId: connection.connectionId, toolName: 'search' }],
  })
  const [item] = (
    result.structuredContent as {
      items: Array<{
        connectionId: string
        toolId: string
        definitionFingerprint: string
      }>
    }
  ).items

  if (!item) {
    throw new Error('Fixture Connection tool is unavailable.')
  }

  const { connectionId, toolId, definitionFingerprint } = item

  return { connectionId, toolId, definitionFingerprint }
}

export async function findTool(client: Client, connectionId: string, toolName: string) {
  const result = await client.callTool({
    name: 'patchbay.search',
    arguments: { connectionId, query: toolName },
  })
  const item = (
    result.structuredContent as {
      items: Array<{
        connectionId: string
        toolId: string
        toolName: string
        definitionFingerprint: string
      }>
    }
  ).items.find((tool) => tool.toolName === toolName)

  if (!item) {
    throw new Error(`Expected permitted tool ${toolName}.`)
  }

  return {
    connectionId: item.connectionId,
    toolId: item.toolId,
    definitionFingerprint: item.definitionFingerprint,
  }
}
