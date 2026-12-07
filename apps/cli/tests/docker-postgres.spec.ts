import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { connectionIdSchema, restoreReportSchema } from '@patchbay/contracts'
import { expect, test } from '@playwright/test'
import { z } from 'zod'
import { openClientAction } from './client-controls.js'
import { controlledClient } from './consumer-client.js'
import { dataDir, restoredDataDir, withDockerRelease } from './docker-postgres-installation.js'
import { operator } from './github-fixture.js'
import {
  assertToolDenied,
  createGrantStudio,
  findTool,
  workspaceConnectionSettings,
} from './personal-mcp-fixture.js'
import { restoreBackupSecret } from './restore-fixture.js'
import { retainClientAuthorization } from './retained-client-fixture.js'
import { visitPersonalWorkspace } from './workspace-navigation.js'

const image = process.env.PATCHBAY_DOCKER_IMAGE ?? ''
const platform = process.env.PATCHBAY_DOCKER_PLATFORM ?? ''
const tokensSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1) })
const workspaceReviewSchema = z.object({
  acknowledgmentDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
})

for (const mode of ['compose', 'external'] as const) {
  test(`PostgreSQL release serves the dashboard and protected MCP with ${mode} storage`, async ({
    browser,
  }) => {
    test.skip(!image || !platform, 'Select a built image and target platform explicitly')
    test.setTimeout(240_000)

    await withDockerRelease({ mode, image, platform }, async (release) => {
      const { dashboard, mcp } = release
      const resource = `${mcp.origin}/mcp`
      const headers = {
        Origin: dashboard.origin,
        'Content-Type': 'application/json',
        'X-Patchbay-Request': '1',
      }
      const context = await browser.newContext({ ignoreHTTPSErrors: true })
      const client = new Client({ name: 'Packaged MCP fixture', version: '1' })
      const freshClient = new Client({ name: 'Recovered packaged MCP fixture', version: '1' })
      const registrations: Array<Awaited<ReturnType<typeof controlledClient>>> = []

      try {
        await release.github.intercept(context)
        const page = await context.newPage()
        async function claim(code: string) {
          await page.goto(`${dashboard.origin}/setup`)
          await page.getByLabel('Setup code', { exact: true }).fill(code)
          await page.getByRole('button', { name: 'Continue with GitHub' }).click()
          await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
          await visitPersonalWorkspace(page)
        }

        const initialStatus =
          await test.step('Start before GitHub and claim using the stopped image CLI', async () => {
            await release.start({ githubEnabled: false })
            await page.goto(`${dashboard.origin}/setup`)
            const setupPanel = page.getByRole('main')
            await expect(
              setupPanel.getByRole('heading', { name: 'Claim the installation' }),
            ).toBeVisible()
            await expect(setupPanel.getByText('GITHUB_CLIENT_ID', { exact: true })).toBeVisible()
            const status = await release.status()
            expect(status).toMatchObject({ mode: 'collaborative', setup: 'required' })
            await release.stop()
            const code = await release.setup(dataDir)
            await release.start()
            await claim(code)
            await expect(release.status()).resolves.toMatchObject({
              installationId: status.installationId,
              setup: 'complete',
            })

            return status
          })

        const metadataPath = '/.well-known/oauth-protected-resource/mcp'
        const discovery = await mcp.request(metadataPath)
        const metadata = await discovery.json()
        expect(metadata).toMatchObject({
          resource,
          authorization_servers: [`${dashboard.origin}/oauth`],
        })
        const challenge = await mcp.request('/mcp')
        expect(challenge.status).toBe(401)
        expect(challenge.headers.get('www-authenticate')).toContain(
          `resource_metadata="${mcp.origin}${metadataPath}"`,
        )
        for (const path of [
          '/setup',
          '/health/ready',
          '/api/auth/callback/github',
          '/api/management/v1/credentials',
          '/oauth/token',
        ]) {
          const denied = await mcp.request(path)
          expect(denied.status, path).toBe(404)
        }
        const wrongHost = await dashboard.request('/health/ready', {
          headers: { Host: 'localhost:7331' },
        })
        expect(wrongHost.status).toBe(403)

        await page.goto(`${dashboard.origin}/workspaces`)
        const workspace = await createGrantStudio(page, 'Packaged Workspace')
        const created = await page.request.post(`${dashboard.origin}/api${workspace}/connections`, {
          headers,
          data: workspaceConnectionSettings('Packaged Connection', release.upstreamCredential),
        })
        expect(created.status()).toBe(201)
        const connection: unknown = await created.json()
        const { id } = connectionIdSchema.strip().parse(connection)
        const detail = `${dashboard.origin}${workspace}/connections/${id}`
        await page.goto(`${detail}/access`)
        const grant = page.getByRole('row').filter({ hasText: operator.email })
        await expect(grant.getByText('No grant', { exact: true })).toBeVisible()

        const authorize = async (label: string, signIn = false) => {
          const oauth = await controlledClient(
            dashboard.origin,
            label,
            'none',
            true,
            'mcp',
            fetch,
            'localhost',
          )
          registrations.push(oauth)
          const authorization = oauth.authorization(resource)
          await page.goto(authorization.url)
          if (signIn) {
            await page.getByRole('button', { name: 'Sign in with GitHub' }).click()
          }
          const consent = page.getByRole('button', { name: 'Authorize client', exact: true })
          await expect(consent).toBeVisible()
          expect(new URL(page.url()).origin).toBe(dashboard.origin)
          await consent.click()
          await expect(
            page.getByRole('heading', { name: 'Client callback received' }),
          ).toBeVisible()
          const callback = oauth.callbacks.at(-1)
          expect(callback?.searchParams.get('iss')).toBe(`${dashboard.origin}/oauth`)
          const code = callback?.searchParams.get('code') ?? ''
          const wrong = await oauth.exchange(
            code,
            authorization.verifier,
            `${dashboard.origin}/mcp`,
          )
          expect(wrong.status).toBe(400)
          const wrongResource = await wrong.json()
          expect(wrongResource).toMatchObject({ error: 'invalid_target' })

          const exchange = await oauth.exchange(code, authorization.verifier, resource)
          expect(exchange.status).toBe(200)
          const payload: unknown = await exchange.json()

          return { oauth, tokens: tokensSchema.parse(payload) }
        }

        const logout = await page.request.post(`${dashboard.origin}/api/identity/logout`, {
          headers,
          data: {},
        })
        expect(logout.status()).toBe(200)
        const originalAuthorization = await authorize('Packaged client', true)
        await retainClientAuthorization(
          release.clientStore('patchbay'),
          originalAuthorization.oauth.id,
        )
        const bearer = { Authorization: `Bearer ${originalAuthorization.tokens.access_token}` }
        const wrongListener = await dashboard.request('/mcp', { headers: bearer })
        expect(wrongListener.status).toBe(404)

        const connect = (mcpClient: Client, token: string) => {
          return mcpClient.connect(
            new StreamableHTTPClientTransport(new URL(resource), {
              requestInit: { headers: { Authorization: `Bearer ${token}` } },
            }),
          )
        }

        await connect(client, originalAuthorization.tokens.access_token)
        const listed = await client.listTools()
        expect(listed.tools.map(({ name }) => name)).toEqual([
          'patchbay.call',
          'patchbay.describe',
          'patchbay.search',
        ])
        const empty = await client.callTool({ name: 'patchbay.search', arguments: {} })
        expect(empty.structuredContent).toMatchObject({ items: [] })
        await page.goto(`${detail}/access`)
        await grant.getByRole('button', { name: 'Edit grant' }).click()
        await page.getByRole('radio', { name: 'All tools', exact: true }).check()
        await page.getByRole('button', { name: 'Save grant' }).click()
        await expect(grant.getByText('All tools', { exact: true })).toBeVisible()
        const tool = await findTool(client, id, 'search')

        const invoke = async (mcpClient: Client) => {
          const result = await mcpClient.callTool({
            name: 'patchbay.call',
            arguments: { ...tool, arguments: { query: 'packaged' } },
          })
          expect(result.content).toEqual([{ type: 'text', text: 'Docker selected account' }])
        }

        await invoke(client)
        const called = await release.upstreamEvidence()
        expect(called).toEqual({ invocations: 1, rejectedCredentials: 0 })
        await release.checkLogs(originalAuthorization.tokens.access_token)

        if (release.mode === 'external') {
          await page.goto(`${dashboard.origin}/clients`)
          const row = page.getByRole('row').filter({ hasText: 'Packaged client' })
          await openClientAction(page, 'Packaged client', 'Revoke')
          await page.getByRole('button', { name: 'Confirm revocation' }).click()
          await expect(row).toContainText('Revoked')
          const revoked = await mcp.request('/mcp', { headers: bearer })
          expect(revoked.status).toBe(401)

          return
        }

        await test.step('Restart and replace both Compose containers with their retained volumes', async () => {
          const originalApp = await release.appId()
          const originalDatabase = await release.databaseId()
          await release.restart()
          const restartedApp = await release.appId()
          expect(restartedApp).toBe(originalApp)
          await invoke(client)
          await release.start({ recreate: true })
          const replacementApp = await release.appId()
          const replacementDatabase = await release.databaseId()
          expect(replacementApp).not.toBe(originalApp)
          expect(replacementDatabase).not.toBe(originalDatabase)
          await expect(release.status()).resolves.toMatchObject({
            installationId: initialStatus.installationId,
            setup: 'complete',
          })
          await invoke(client)
          const calls = await release.upstreamEvidence()
          expect(calls).toEqual({
            invocations: 3,
            rejectedCredentials: 0,
          })
          await release.checkLogs(originalAuthorization.tokens.access_token)
        })

        await test.step('Restore through the stopped image CLI and exercise fresh authority', async () => {
          const archive = 'installation.pby'
          await release.stop()
          await release.stoppedCli(
            [
              'backup',
              'export',
              '--data-dir',
              dataDir,
              '--output',
              `${dataDir}/${archive}`,
              '--backup-secret-stdin',
            ],
            { input: restoreBackupSecret },
          )
          const report = await release.restore(archive, restoreBackupSecret)
          const restored = restoreReportSchema.parse(JSON.parse(report))
          expect(restored).toMatchObject({
            installationId: initialStatus.installationId,
            collaborative: { operator: 'local-setup-required' },
          })
          const code = await release.setup(restoredDataDir)
          await release.start()
          const archivedToken = await mcp.request('/mcp', { headers: bearer })
          expect(archivedToken.status).toBe(401)
          const archivedRefresh = await originalAuthorization.oauth.refresh(
            originalAuthorization.tokens.refresh_token,
            resource,
          )
          expect(archivedRefresh.ok).toBe(false)
          const archivedSession = await page.request.get(`${dashboard.origin}/api/workspaces`)
          expect(archivedSession.ok()).toBe(false)
          await claim(code)
          const fresh = await authorize('Recovered packaged client')
          await retainClientAuthorization(release.clientStore('patchbay_restored'), fresh.oauth.id)
          await connect(freshClient, fresh.tokens.access_token)
          await assertToolDenied(freshClient, tool)

          await release.stop()
          const reviewArgs = [
            'backup',
            'review-workspace',
            '--data-dir',
            restoredDataDir,
            '--workspace',
            workspace.split('/').at(-1) ?? '',
            '--json',
          ]
          const reviewOutput = await release.stoppedCli(reviewArgs)
          const review = workspaceReviewSchema.parse(JSON.parse(reviewOutput))
          await release.stoppedCli([...reviewArgs, '--acknowledge', review.acknowledgmentDigest])
          await release.start()
          await page.goto(detail)
          await expect(
            page.getByRole('heading', { name: 'Review archived Connection' }),
          ).toBeVisible()
          await page.getByRole('button', { name: 'Confirm archived binding' }).click()
          await assertToolDenied(freshClient, tool)
          await page.getByRole('button', { name: 'Refresh tools', exact: true }).click()
          await expect(page.getByRole('status')).toContainText(
            'Tools refreshed. 1 supported tools.',
          )
          const restoredTool = await findTool(freshClient, id, 'search')
          expect(restoredTool).toEqual(tool)
          await invoke(freshClient)
          const calls = await release.upstreamEvidence()
          expect(calls).toEqual({
            invocations: 4,
            rejectedCredentials: 0,
          })
          await release.checkLogs(fresh.tokens.access_token, restoreBackupSecret)
        })
      } finally {
        await Promise.all([
          client.close(),
          freshClient.close(),
          context.close(),
          ...registrations.map((registration) => registration.close()),
        ])
      }
    })
  })
}
