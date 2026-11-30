import { access, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { installationStatusSchema, restoreReportSchema } from '@patchbay/contracts'
import { controlledClient } from './consumer-client.js'
import { friend, githubFixture, operator } from './github-fixture.js'
import { availableLoopbackPort, createInstallation, expect, test } from './installation.js'
import {
  assertToolDenied,
  createGrantStudio,
  findTool,
  workspaceConnectionSettings,
} from './personal-mcp-fixture.js'
import { createPostgresDatabase, postgresBin } from './postgres-installation.js'
import { transformArtifact } from './restore-artifact.js'
import { restoreBackupSecret } from './restore-fixture.js'
import { createTlsProxy } from './tls-proxy.js'
import { upstreamFixture } from './upstream.js'

function proxyFetch(proxy: Awaited<ReturnType<typeof createTlsProxy>>): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    expect(url.origin).toBe(proxy.origin)
    const body = request.body ? await request.text() : undefined

    return proxy.request(url.pathname + url.search, {
      method: request.method,
      headers: Object.fromEntries(request.headers),
      ...(body === undefined ? {} : { body }),
    })
  }
}

test('stopped PostgreSQL backup restores a credential-backed Shared Workspace under fresh authority', async ({
  browser,
}) => {
  test.skip(!postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN to the PostgreSQL bin directory.')
  test.setTimeout(150_000)
  const source = await createPostgresDatabase()
  const target = await createPostgresDatabase()
  const installation = await createInstallation()
  const cleanup: Array<() => Promise<unknown>> = []
  try {
    const mcpPort = await availableLoopbackPort()
    const proxyDirectory = join(installation.directory, 'mcp-proxy')
    await mkdir(proxyDirectory)
    const dashboard = await createTlsProxy(installation.directory, installation.url, '127.0.0.1')
    cleanup.push(dashboard.close)
    const mcp = await createTlsProxy(proxyDirectory, `http://127.0.0.1:${mcpPort}`, 'localhost')
    cleanup.push(mcp.close)
    const github = await githubFixture(dashboard.origin)
    cleanup.push(github.close)
    const upstream = await upstreamFixture()
    cleanup.push(upstream.close)
    const resource = `${mcp.origin}/mcp`
    const archive = join(installation.directory, 'postgres.pby')
    const destination = join(installation.directory, 'restored')
    const canary = 'private-postgres-restore-canary'
    const headers = {
      Origin: dashboard.origin,
      'Content-Type': 'application/json',
      'X-Patchbay-Request': '1',
    }
    const cli = (args: string[], database = source.url, input?: string) => {
      return installation.launch(args, false, input, { PATCHBAY_DATABASE_URL: database }).result()
    }
    const retainedLauncher = process.env.PATCHBAY_TEST_POSTGRES_PRE_RECOVERY_LAUNCHER
    const serve = async (dataDir: string, database: string, launcher?: string) => {
      const server = installation.launch(
        [
          'serve',
          '--data-dir',
          dataDir,
          '--port',
          String(installation.port),
          '--origin',
          dashboard.origin,
          '--mcp-port',
          String(mcpPort),
          '--mcp-origin',
          mcp.origin,
        ],
        false,
        undefined,
        {
          ...github.environment,
          PATCHBAY_DATABASE_URL: database,
          PATCHBAY_TEST_NOTION_ORIGIN: new URL(upstream.endpoint).origin,
          NODE_OPTIONS: `${github.environment.NODE_OPTIONS} --import ${new URL('./fixtures/notion-transport.mjs', import.meta.url).href}`,
        },
        launcher,
      )
      await server.ready(() => dashboard.request('/health/ready'))

      return server
    }
    const setup = async (
      dataDir: string,
      database: string,
      filename: string,
      launcher?: string,
    ) => {
      const output = join(installation.directory, filename)
      const issued = await installation
        .launch(
          ['operator', 'setup', '--data-dir', dataDir, '--output', output],
          false,
          undefined,
          { PATCHBAY_DATABASE_URL: database },
          launcher,
        )
        .result()
      expect(issued.code, issued.stderr).toBe(0)

      const contents = await readFile(output, 'utf8')

      return contents.trim()
    }
    const openPage = async () => {
      const context = await browser.newContext({ ignoreHTTPSErrors: true })
      cleanup.push(() => context.close())
      await github.intercept(context)

      return context.newPage()
    }
    const claim = async (page: Awaited<ReturnType<typeof openPage>>, code: string) => {
      await page.goto(`${dashboard.origin}/setup`)
      await page.getByLabel('Setup code', { exact: true }).fill(code)
      await page.getByRole('button', { name: 'Continue with GitHub' }).click()
      await page.getByRole('button', { name: 'Confirm Installation Operator' }).click()
      await expect(page.getByRole('heading', { name: 'Personal Workspace' })).toBeVisible()

      return new URL(page.url()).pathname
    }
    const authorize = async (page: Awaited<ReturnType<typeof openPage>>, label: string) => {
      const client = await controlledClient(
        dashboard.origin,
        label,
        'none',
        true,
        'mcp',
        proxyFetch(dashboard),
        'localhost',
      )
      cleanup.push(client.close)
      const request = client.authorization(resource)
      await page.goto(request.url)
      await page.getByRole('button', { name: 'Authorize client', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Client callback received' })).toBeVisible()
      const response = await client.exchange(
        client.callbacks.at(-1)?.searchParams.get('code') ?? '',
        request.verifier,
        resource,
      )
      expect(response.status, await response.clone().text()).toBe(200)
      const tokens: { access_token: string; refresh_token: string } = await response.json()

      return { client, tokens }
    }
    const connect = async (token: string) => {
      const client = new Client({ name: 'Recovery fixture', version: '1' })
      cleanup.push(() => client.close())
      await client.connect(
        new StreamableHTTPClientTransport(new URL(resource), {
          fetch: proxyFetch(mcp),
          requestInit: { headers: { Authorization: `Bearer ${token}` } },
        }),
      )

      return client
    }

    const oldCode = await setup(
      installation.dataDir,
      source.url,
      'setup-original',
      retainedLauncher,
    )
    let server = await serve(installation.dataDir, source.url, retainedLauncher)
    const status = async () => {
      const response = await dashboard.request('/api/installation/status')
      const body: unknown = await response.json()

      return installationStatusSchema.parse(body)
    }
    const original = await status()
    const oldPage = await openPage()
    const personal = await claim(oldPage, oldCode)
    await oldPage.goto(`${dashboard.origin}/workspaces`)
    const studio = await createGrantStudio(oldPage, 'Archived Studio')
    await oldPage.goto(`${dashboard.origin}/workspaces`)
    const other = await createGrantStudio(oldPage, 'Separate Studio')
    const created = await oldPage.request.post(`${dashboard.origin}/api${studio}/connections`, {
      headers,
      data: {
        ...workspaceConnectionSettings('Archived credential', canary),
        securityScheme: 'saved-remote-mcp-metadata',
        securitySelections: { fixture: 'retained' },
      },
    })
    expect(created.status(), await created.text()).toBe(201)
    const { id: connectionId } = await created.json()
    const detail = `${dashboard.origin}${studio}/connections/${connectionId}`
    await oldPage.goto(`${detail}/access`)
    const grant = oldPage.getByRole('row').filter({ hasText: operator.email })
    await grant.getByRole('button', { name: 'Edit grant' }).click()
    await oldPage.getByRole('radio', { name: 'All tools', exact: true }).check()
    await oldPage.getByRole('button', { name: 'Save grant' }).click()
    await expect(grant.getByText('All tools', { exact: true })).toBeVisible()
    const old = await authorize(oldPage, 'Archived PostgreSQL client')
    const oldMcp = await connect(old.tokens.access_token)
    const binding = await findTool(oldMcp, connectionId, 'search')
    const invoke = (client: Client, query: string) => {
      return client.callTool({
        name: 'patchbay.call',
        arguments: { ...binding, arguments: { query } },
      })
    }
    const called = await invoke(oldMcp, 'before restore')
    expect(called.content).toEqual([{ type: 'text', text: 'Selected account result' }])
    expect(upstream.calls.at(-1)).toMatchObject({ authorization: `Bearer ${canary}` })

    const retired = await authorize(oldPage, 'Retired PostgreSQL client')
    await oldPage.goto(`${dashboard.origin}/clients`)
    const retiredRow = oldPage.getByRole('row').filter({ hasText: 'Retired PostgreSQL client' })
    await retiredRow.getByRole('button', { name: 'Revoke authorization' }).click()
    await oldPage.getByRole('button', { name: 'Confirm revocation' }).click()
    await expect(retiredRow).toContainText('Inactive')
    expect((await retired.client.refresh(retired.tokens.refresh_token, resource)).ok).toBe(false)

    const exportArgs = [
      'backup',
      'export',
      '--data-dir',
      installation.dataDir,
      '--output',
      archive,
      '--backup-secret-stdin',
    ]
    const busy = await cli(exportArgs, source.url, restoreBackupSecret)
    expect(busy.stderr).toContain('INSTALLATION_BUSY')
    await server.stop()
    const exported = await cli(exportArgs, source.url, restoreBackupSecret)
    expect(exported.code, exported.stderr).toBe(0)
    expect(exported.stdout).not.toContain(canary)

    function restoreFlags(dataDir: string, input: string) {
      return [
        'backup',
        'restore',
        '--input',
        input,
        '--data-dir',
        dataDir,
        '--origin',
        dashboard.origin,
        '--backup-secret-stdin',
        '--yes',
        '--json',
      ]
    }

    if (retainedLauncher) {
      const oldReader = await installation
        .launch(
          restoreFlags(destination, archive),
          false,
          restoreBackupSecret,
          {},
          retainedLauncher,
        )
        .result()
      expect(oldReader.stderr).toContain('BACKUP_UNSUPPORTED')
      await expect(access(destination)).rejects.toMatchObject({ code: 'ENOENT' })

      server = await serve(installation.dataDir, source.url, retainedLauncher)
      const restarted = await status()
      expect(restarted).toMatchObject({
        installationId: original.installationId,
        setup: 'complete',
      })
      await server.stop()
    }

    const restore = (
      dataDir = destination,
      database = target.url,
      secret = restoreBackupSecret,
      input = archive,
    ) => cli(restoreFlags(dataDir, input), database, secret)
    const before = upstream.calls.length
    expect((await restore(destination, source.url)).stderr).toContain('RESTORE_DATABASE_NOT_EMPTY')
    expect(
      (await restore(destination, target.url, 'incorrect restore passphrase')).stderr,
    ).toContain('BACKUP_INVALID')
    await expect(access(destination)).rejects.toMatchObject({ code: 'ENOENT' })
    const invalidBinding = join(installation.directory, 'invalid-credential.pby')
    await transformArtifact(archive, invalidBinding, restoreBackupSecret, ({ components }) => {
      const snapshot = JSON.parse(components[2]?.toString('utf8') ?? '')
      const envelope = JSON.parse(snapshot.connection[0].encrypted_credential)
      envelope[2] = Buffer.alloc(16).toString('base64')
      snapshot.connection[0].encrypted_credential = JSON.stringify(envelope)
      components[2] = Buffer.from(JSON.stringify(snapshot))
    })
    expect(
      (await restore(destination, target.url, restoreBackupSecret, invalidBinding)).stderr,
    ).toContain('CREDENTIAL_UNAVAILABLE')
    await expect(access(destination)).rejects.toMatchObject({ code: 'ENOENT' })

    const restored = await restore()
    expect(restored.code, restored.stderr).toBe(0)
    const report = restoreReportSchema.parse(JSON.parse(restored.stdout))
    expect(report).toMatchObject({
      installationId: original.installationId,
      collaborative: { operator: 'local-setup-required' },
      resetCounts: { installation_operator: 1, user_client_authorization: 1 },
    })
    expect(restored.stdout).not.toContain(canary)
    expect(await readFile(join(destination, 'restore-report.json'), 'utf8')).not.toContain(canary)
    expect(upstream.calls).toHaveLength(before)
    expect((await restore()).stderr).toContain('RESTORE_DESTINATION_EXISTS')

    const restoredArchive = join(installation.directory, 'restored-with-history.pby')
    const reexported = await cli(
      [
        'backup',
        'export',
        '--data-dir',
        destination,
        '--output',
        restoredArchive,
        '--backup-secret-stdin',
      ],
      target.url,
      restoreBackupSecret,
    )
    expect(reexported.code, reexported.stderr).toBe(0)
    const damagedHistory = join(installation.directory, 'damaged-history.pby')
    await transformArtifact(
      restoredArchive,
      damagedHistory,
      restoreBackupSecret,
      ({ components }) => {
        const snapshot = JSON.parse(components[2]?.toString('utf8') ?? '')
        const record = snapshot.restore_history.find(
          (entry: { category: string }) => entry.category === 'consumer_record',
        )
        const envelope = JSON.parse(record.value.payload)
        envelope[2] = Buffer.alloc(16).toString('base64url')
        record.value.payload = JSON.stringify(envelope)
        components[2] = Buffer.from(JSON.stringify(snapshot))
      },
    )
    const damagedDestination = join(installation.directory, 'refused-history')
    const refusedHistory = await restore(
      damagedDestination,
      target.url,
      restoreBackupSecret,
      damagedHistory,
    )
    expect(refusedHistory.stderr).toContain('BACKUP_INVALID')
    await expect(access(damagedDestination)).rejects.toMatchObject({ code: 'ENOENT' })

    const restoredKey = await readFile(join(destination, 'installation.key'))
    const originalKey = await readFile(join(installation.dataDir, 'installation.key'))
    expect(restoredKey.equals(originalKey)).toBe(true)
    const expiredCode = await setup(destination, target.url, 'setup-expiring')
    await installation.advanceClock(15 * 60_000 + 1)
    server = await serve(destination, target.url)
    expect(await status()).toMatchObject({
      installationId: original.installationId,
      createdAt: original.createdAt,
      setup: 'required',
    })
    expect((await oldPage.request.get(`${dashboard.origin}/api/workspaces`)).ok()).toBe(false)
    for (const authorization of [old, retired]) {
      const { access_token, refresh_token } = authorization.tokens
      expect(
        (await mcp.request('/mcp', { headers: { Authorization: `Bearer ${access_token}` } }))
          .status,
      ).toBe(401)
      expect((await authorization.client.refresh(refresh_token, resource)).ok).toBe(false)
    }
    const claimant = await openPage()
    const submitSetup = (page: typeof claimant, code: string) => {
      return page.request.post(`${dashboard.origin}/api/identity/setup`, {
        headers,
        data: { code },
      })
    }
    expect((await submitSetup(claimant, expiredCode)).ok()).toBe(false)
    await server.stop()
    const freshCode = await setup(destination, target.url, 'setup-restored')
    server = await serve(destination, target.url)
    expect((await submitSetup(claimant, oldCode)).ok()).toBe(false)
    github.select(friend)
    await claim(claimant, freshCode)
    expect(await status()).toMatchObject({ setup: 'complete' })
    github.select(operator)
    const freshPage = await openPage()
    await freshPage.goto(`${dashboard.origin}/login`)
    await freshPage.getByRole('button', { name: 'Sign in with GitHub' }).click()
    await expect(freshPage).toHaveURL(`${dashboard.origin}${personal}`)
    const detailResponse = () =>
      freshPage.request.get(`${dashboard.origin}/api${studio}/connections/${connectionId}`)
    expect((await detailResponse()).ok()).toBe(false)
    const fresh = await authorize(freshPage, 'Fresh PostgreSQL client')
    const freshMcp = await connect(fresh.tokens.access_token)
    const restricted = await freshMcp.callTool({ name: 'patchbay.search', arguments: {} })
    expect(restricted.structuredContent).toMatchObject({ items: [] })
    await assertToolDenied(freshMcp, binding)
    expect(upstream.calls).toHaveLength(before)

    const review = (workspacePath: string, acknowledgment?: string) => {
      return cli(
        [
          'backup',
          'review-workspace',
          '--data-dir',
          destination,
          '--workspace',
          workspacePath.split('/').at(-1) ?? '',
          '--json',
          ...(acknowledgment === undefined ? [] : ['--acknowledge', acknowledgment]),
        ],
        target.url,
      )
    }
    const lockedReview = await review(studio)
    expect(lockedReview.stderr).toContain('INSTALLATION_BUSY')
    await server.stop()
    const inspected = await review(studio)
    expect(inspected.code, inspected.stderr).toBe(0)
    const { acknowledgmentDigest } = JSON.parse(inspected.stdout)
    expect((await review(studio, `sha256:${'0'.repeat(64)}`)).stderr).toContain(
      'RESTORE_REVIEW_REQUIRED',
    )
    const stillPending = await review(studio)
    expect(JSON.parse(stillPending.stdout).acknowledgmentDigest).toBe(acknowledgmentDigest)
    const approved = await review(studio, acknowledgmentDigest)
    expect(approved.code, approved.stderr).toBe(0)
    const otherPolicy = await review(other)
    expect(JSON.parse(otherPolicy.stdout).policy.state).toBe('review-required')
    server = await serve(destination, target.url)
    expect((await detailResponse()).ok()).toBe(true)
    expect((await claimant.request.get(`${dashboard.origin}/api${studio}`)).ok()).toBe(false)

    const saved = await detailResponse()
    expect(await saved.json()).toMatchObject({
      securityScheme: 'saved-remote-mcp-metadata',
      securitySelections: { fixture: 'retained' },
    })
    const probe = await freshPage.request.post(
      `${dashboard.origin}/api${studio}/connections/${connectionId}/probe`,
      { headers, data: {} },
    )
    expect(probe.status()).toBe(409)
    expect(await probe.json()).toMatchObject({ error: { code: 'RESTORE_REVIEW_REQUIRED' } })
    await assertToolDenied(freshMcp, binding)
    expect(upstream.calls).toHaveLength(before)
    await freshPage.goto(detail)
    await expect(
      freshPage.getByRole('heading', { name: 'Review archived Connection' }),
    ).toBeVisible()
    await freshPage.getByRole('button', { name: 'Confirm archived binding' }).click()
    await expect(
      freshPage.getByRole('heading', { name: 'Review archived Connection' }),
    ).toHaveCount(0)
    await assertToolDenied(freshMcp, binding)
    expect(upstream.calls).toHaveLength(before)
    await freshPage.getByRole('button', { name: 'Refresh tools', exact: true }).click()
    await expect(freshPage.getByRole('status')).toContainText('Tools refreshed. 1 supported tools.')
    expect(await findTool(freshMcp, connectionId, 'search')).toEqual(binding)
    expect((await invoke(freshMcp, 'after restore')).content).toEqual([
      { type: 'text', text: 'Selected account result' },
    ])
    expect(upstream.calls.at(-1)).toMatchObject({
      authorization: `Bearer ${canary}`,
      arguments: { query: 'after restore' },
    })
    await server.stop()
    server = await serve(destination, target.url)
    expect((await invoke(freshMcp, 'after restart')).content).toEqual([
      { type: 'text', text: 'Selected account result' },
    ])
    await server.stop()
  } finally {
    try {
      for (const close of cleanup.reverse()) {
        await close()
      }
    } finally {
      await installation.dispose()
      await target.dispose()
      await source.dispose()
    }
  }
})
