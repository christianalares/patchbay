import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import {
  catalogDigestSchema,
  installationStatusSchema,
  restoredWorkspacePolicySchema,
  restoreReportSchema,
} from '@patchbay/contracts'
import type { Browser } from '@playwright/test'
import { createBot, issueBotToken, setBotGrant } from './bot-installation.js'
import { openClientAction } from './client-controls.js'
import { controlledClient } from './consumer-client.js'
import { friend, githubFixture, operator } from './github-fixture.js'
import {
  availableLoopbackPort,
  createInstallation,
  expect,
  installationCliPath,
  test,
} from './installation.js'
import { connectTriggerDev, openapiFixture, triggerListRunsTool } from './openapi.js'
import {
  assertToolDenied,
  createGrantStudio,
  findTool,
  joinGrantStudio,
  workspaceConnectionSettings,
} from './personal-mcp-fixture.js'
import { createPostgresDatabase, postgresBin } from './postgres-installation.js'
import { damageSnapshot, transformArtifact } from './restore-artifact.js'
import { restoreBackupSecret } from './restore-fixture.js'
import { type RetainedClientStore, retainClientAuthorization } from './retained-client-fixture.js'
import { createTlsProxy } from './tls-proxy.js'
import {
  consentWorkspaceOAuth,
  startWorkspaceOAuth,
  upstreamOAuthFixture,
} from './upstream-oauth.js'
import { visitPersonalWorkspace, visitWorkspaceAppSetup } from './workspace-navigation.js'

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

async function rehearseRestore(browser: Browser, fromSqlite: boolean) {
  test.skip(!postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN to the PostgreSQL bin directory.')
  const retainedSqliteLauncher = process.env.PATCHBAY_TEST_SQLITE_CUTOVER_LAUNCHER
  test.skip(
    fromSqlite && !retainedSqliteLauncher,
    'Set PATCHBAY_TEST_SQLITE_CUTOVER_LAUNCHER to the retained SQLite release launcher.',
  )
  test.setTimeout(150_000)
  const source = await createPostgresDatabase()
  const target = await createPostgresDatabase()
  const installation = await createInstallation()
  const sourceDatabase = fromSqlite ? undefined : source.url
  const storage = (database: string | undefined): Record<string, string> => {
    return database === undefined ? {} : { PATCHBAY_DATABASE_URL: database }
  }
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
    const provider = await upstreamOAuthFixture(true, 'https://mcp.notion.com')
    const upstream = provider.resource
    provider.controls.scope = 'default'
    cleanup.push(() => provider.close())
    const trigger = await openapiFixture()
    trigger.controls.body = '{"data":[]}'
    cleanup.push(trigger.close.bind(trigger))
    const resource = `${mcp.origin}/mcp`
    const archive = join(installation.directory, 'source.pby')
    const destination = join(installation.directory, 'restored')
    const slackClientId = '123456789.987654321'
    const slackCallback = `${dashboard.origin}/api/upstream/oauth/callback/slack`
    const canary = 'private-postgres-restore-canary'
    const headers = {
      Origin: dashboard.origin,
      'Content-Type': 'application/json',
      'X-Patchbay-Request': '1',
    }
    const cli = (args: string[], database: string, input?: string) => {
      return installation
        .launch(args, false, input, {
          PATCHBAY_DATABASE_URL: database,
          PATCHBAY_SLACK_CLIENT_ID: slackClientId,
        })
        .result()
    }
    const retainedLauncher = fromSqlite
      ? retainedSqliteLauncher
      : process.env.PATCHBAY_TEST_POSTGRES_PRE_RECOVERY_LAUNCHER
    const serve = async (dataDir: string, database: string | undefined, launcher?: string) => {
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
          ...storage(database),
          PATCHBAY_SLACK_CLIENT_ID: slackClientId,
          PATCHBAY_TEST_NOTION_ORIGIN: provider.transportOrigin,
          PATCHBAY_TEST_TRIGGER_ORIGIN: new URL(trigger.endpoint).origin,
          NODE_OPTIONS: `${github.environment.NODE_OPTIONS} --import ${new URL('./fixtures/notion-transport.mjs', import.meta.url).href}`,
        },
        launcher,
      )
      await server.ready(() => dashboard.request('/health/ready'))

      return server
    }
    const setup = async (
      dataDir: string,
      database: string | undefined,
      filename: string,
      launcher?: string,
    ) => {
      const output = join(installation.directory, filename)
      const issued = await installation
        .launch(
          ['operator', 'setup', '--data-dir', dataDir, '--output', output],
          false,
          undefined,
          storage(database),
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
      await visitPersonalWorkspace(page)

      return new URL(page.url()).pathname
    }
    const authorize = async (
      page: Awaited<ReturnType<typeof openPage>>,
      label: string,
      retainSharedAccess?: RetainedClientStore,
    ) => {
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
      if (retainSharedAccess) {
        await retainClientAuthorization(retainSharedAccess, client.id)
      }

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
      sourceDatabase,
      'setup-original',
      retainedLauncher,
    )
    let server = await serve(installation.dataDir, sourceDatabase, retainedLauncher)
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
    const triggerKey = 'trigger-restore-fixture-key'
    const triggerPath =
      fromSqlite || retainedLauncher
        ? null
        : await connectTriggerDev(oldPage, `${dashboard.origin}${studio}`, triggerKey)
    let departedOpenapiId: string | undefined
    if (triggerPath) {
      const departing = await openPage()
      await oldPage.goto(dashboard.origin + studio)
      await joinGrantStudio(
        oldPage,
        departing,
        github,
        friend,
        'Workspace Admin',
        dashboard.origin + studio,
      )
      github.select(operator)
      await visitWorkspaceAppSetup(departing, dashboard.origin + studio, 'Trigger.dev')
      await departing.getByLabel('Connection name', { exact: true }).fill('Member Trigger.dev')
      await departing.getByLabel('API key', { exact: true }).fill('departing-trigger-test-key')
      await departing.getByRole('button', { name: 'Save Connection', exact: true }).click()
      await expect(
        departing.getByRole('heading', { name: 'Member Trigger.dev', exact: true }),
      ).toBeVisible()
      const path = new URL(departing.url()).pathname
      departedOpenapiId = path.split('/').at(-1)
      await oldPage.goto(`${dashboard.origin}${path}/access`)
      const grant = oldPage.getByRole('row').filter({ hasText: operator.email })
      await grant.getByRole('button', { name: 'Edit grant' }).click()
      await oldPage.getByRole('radio', { name: 'All tools', exact: true }).check()
      await oldPage.getByRole('button', { name: 'Save grant' }).click()
      await expect(grant.getByText('All tools', { exact: true })).toBeVisible()
    }
    const oauthPath =
      fromSqlite || retainedLauncher
        ? null
        : await startWorkspaceOAuth(
            oldPage,
            `${dashboard.origin}${studio}`,
            'Archived Notion',
            'Notion',
            provider,
          )
    let slackPath: string | undefined
    if (oauthPath) {
      await oldPage.getByRole('button', { name: 'Confirm Connection' }).click()
      await expect(oldPage.getByText('Connected with OAuth')).toBeVisible()
      await visitWorkspaceAppSetup(oldPage, `${dashboard.origin}${studio}`, 'Slack')
      await oldPage.getByRole('button', { name: 'Set up OAuth' }).click()
      await expect(oldPage.getByRole('button', { name: 'Sign in with provider' })).toBeEnabled()
      slackPath = new URL(oldPage.url()).pathname.replace(/\/authentication$/, '')
    }
    const oauthId = oauthPath?.split('/').at(-1)
    if (fromSqlite) {
      const observed = await oldPage.request.post(
        `${dashboard.origin}/api${studio}/connections/${connectionId}/probe`,
        { headers, data: {} },
      )
      expect(observed.ok(), await observed.text()).toBe(true)
    }

    await oldPage.goto(`${detail}/access`)
    const grant = oldPage.getByRole('row').filter({ hasText: operator.email })
    await grant.getByRole('button', { name: 'Edit grant' }).click()
    const grantMode = fromSqlite ? 'Selected tools' : 'All tools'
    await oldPage.getByRole('radio', { name: grantMode, exact: true }).check()
    if (fromSqlite) {
      await oldPage.getByRole('checkbox', { name: 'search', exact: true }).check()
    }
    await oldPage.getByRole('button', { name: 'Save grant' }).click()
    await expect(grant.getByText(grantMode, { exact: true })).toBeVisible()
    const old = await authorize(oldPage, 'Archived client', retainedLauncher ? undefined : source)
    const oldMcp = await connect(old.tokens.access_token)
    const binding = await findTool(oldMcp, connectionId, 'search')
    let departedOpenapi: Awaited<ReturnType<typeof findTool>> | undefined
    if (departedOpenapiId) {
      departedOpenapi = await findTool(oldMcp, departedOpenapiId, triggerListRunsTool)
      await oldPage.goto(dashboard.origin + studio)
      const member = oldPage
        .getByRole('table', { name: 'Workspace members' })
        .getByRole('row')
        .filter({ hasText: friend.login })
      await member.getByRole('button', { name: 'Remove member' }).click()
      await oldPage.getByRole('alertdialog').getByRole('button', { name: 'Remove member' }).click()
      await expect(member).toHaveCount(0)
      await assertToolDenied(oldMcp, departedOpenapi)
      expect(trigger.requests).toEqual([])
    }
    const invoke = (client: Client, query: string) => {
      return client.callTool({
        name: 'patchbay.call',
        arguments: { ...binding, arguments: { query } },
      })
    }
    const called = await invoke(oldMcp, 'before restore')
    expect(called.content).toEqual([{ type: 'text', text: 'Selected account result' }])
    expect(upstream.calls.at(-1)).toMatchObject({ authorization: `Bearer ${canary}` })

    let archivedBot: { url: string; token: string } | undefined
    if (!fromSqlite && !retainedLauncher) {
      await oldPage.goto(`${dashboard.origin}${studio}`)
      await createBot(oldPage, 'Archived Bot')
      archivedBot = { url: oldPage.url(), token: await issueBotToken(oldPage, 'Original', 'Never') }
      await oldPage.goto(`${detail}/access`)
      await setBotGrant(oldPage, 'Archived Bot', 'All tools')
    }

    const retired = await authorize(oldPage, 'Retired client')
    await oldPage.goto(`${dashboard.origin}/clients`)
    const retiredRow = oldPage.getByRole('row').filter({ hasText: 'Retired client' })
    if (retainedLauncher) {
      await retiredRow.getByRole('button', { name: 'Revoke authorization' }).click()
    } else {
      await openClientAction(oldPage, 'Retired client', 'Revoke')
    }
    await oldPage.getByRole('button', { name: 'Confirm revocation' }).click()
    await expect(retiredRow).toContainText(retainedLauncher ? 'Inactive' : 'Revoked')
    expect((await retired.client.refresh(retired.tokens.refresh_token, resource)).ok).toBe(false)

    if (!fromSqlite && !retainedLauncher) {
      await oldPage.goto(`${dashboard.origin}${studio}/invite`)
      await oldPage.getByRole('button', { name: 'Create invitation' }).click()
      await oldPage.getByLabel('Recipient email').fill(operator.email)
      await oldPage.getByRole('button', { name: 'Create invitation' }).click()
      const link = oldPage.getByRole('textbox', { name: 'Invitation link' })
      await expect(link).toHaveValue(/\/invitations\//)
      await oldPage.goto(await link.inputValue())
      await oldPage.getByRole('button', { name: 'Continue with GitHub' }).click()
      await expect(oldPage.getByRole('button', { name: 'Accept invitation' })).toBeVisible()
    }

    const exportArgs = [
      'backup',
      'export',
      '--data-dir',
      installation.dataDir,
      '--output',
      archive,
      '--backup-secret-stdin',
    ]
    const exportSource = () => {
      return installation
        .launch(
          exportArgs,
          false,
          restoreBackupSecret,
          storage(sourceDatabase),
          fromSqlite ? retainedLauncher : undefined,
        )
        .result()
    }
    const busy = await exportSource()
    expect(busy.stderr).toContain('INSTALLATION_BUSY')
    await server.stop()
    const exported = await exportSource()
    expect(exported.code, exported.stderr).toBe(0)
    expect(exported.stdout).not.toContain(canary)

    function restoreFlags(dataDir: string, input: string, convert = fromSqlite) {
      return [
        'backup',
        'restore',
        ...(convert ? ['--from-sqlite'] : []),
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

    if (retainedLauncher && !fromSqlite) {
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
    const beforeAttempt = upstream.calls.length
    if (fromSqlite) {
      const noMigrationFlag = await cli(
        restoreFlags(destination, archive, false),
        target.url,
        restoreBackupSecret,
      )
      expect(noMigrationFlag.stderr).toContain('BACKUP_UNSUPPORTED')
      const missingDatabase = await installation
        .launch(restoreFlags(destination, archive), false, restoreBackupSecret)
        .result()
      expect(missingDatabase.stderr).toContain('INPUT_INVALID')
      await source.execute(
        'CREATE TABLE public.kept (id integer); INSERT INTO public.kept VALUES (93);',
      )
    }
    const occupied = await restore(destination, source.url)
    expect(occupied.stderr).toContain('RESTORE_DATABASE_NOT_EMPTY')
    const badSecret = await restore(destination, target.url, 'incorrect restore passphrase')
    expect(badSecret.stderr).toContain('BACKUP_INVALID')
    await expect(access(destination)).rejects.toMatchObject({ code: 'ENOENT' })
    if (fromSqlite) {
      await source.execute('SELECT 1 / (count(*) = 1)::integer FROM public.kept WHERE id = 93;')
      const incompatible = join(installation.directory, 'configured-catalog.pby')
      await transformArtifact(
        archive,
        incompatible,
        restoreBackupSecret,
        async ({ components }) => {
          await damageSnapshot(
            components,
            join(installation.directory, 'configured-catalog.sqlite'),
            "UPDATE catalog_state SET value = json_set(value, '$.revision', 1)",
          )
        },
      )
      const refusedProfile = await restore(
        destination,
        target.url,
        restoreBackupSecret,
        incompatible,
      )
      expect(refusedProfile.stderr).toContain('SQLITE_SOURCE_UNSUPPORTED')
      await expect(access(destination)).rejects.toMatchObject({ code: 'ENOENT' })

      const preload = join(installation.directory, 'interrupt-cutover.mjs')
      const reached = join(installation.directory, 'interrupted-before-commit')
      await writeFile(
        preload,
        `
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const services = createRequire(${JSON.stringify(installationCliPath)}).resolve('@patchbay/services')
const { Client } = createRequire(services)('pg')
const query = Client.prototype.query
Client.prototype.query = function (statement, ...args) {
  const result = query.call(this, statement, ...args)
  if (!(statement?.text ?? '').includes('INSERT INTO public."installation"')) {
    return result
  }
  return result.then(async (inserted) => {
    writeFileSync(${JSON.stringify(reached)}, 'interrupted')
    await new Promise((resolve) => {
      process.once('SIGTERM', resolve)
      process.kill(process.pid, 'SIGTERM')
    })
    return inserted
  })
}
`,
      )
      const interrupted = await installation
        .launch(restoreFlags(destination, archive), false, restoreBackupSecret, {
          PATCHBAY_DATABASE_URL: target.url,
          NODE_OPTIONS: `--import ${pathToFileURL(preload).href}`,
        })
        .result()
      expect(interrupted.code, interrupted.stderr).toBe(1)
      const interruption = await readFile(reached, 'utf8')
      expect(interruption, interrupted.stderr).toBe('interrupted')
      await expect(access(destination)).rejects.toMatchObject({ code: 'ENOENT' })
      expect(upstream.calls).toHaveLength(beforeAttempt)

      server = await serve(installation.dataDir, sourceDatabase, retainedLauncher)
      expect(await status()).toMatchObject({
        installationId: original.installationId,
        createdAt: original.createdAt,
        setup: 'complete',
      })
      const restarted = await connect(old.tokens.access_token)
      const recovered = await invoke(restarted, 'rollback to SQLite')
      expect(recovered.content).toEqual([{ type: 'text', text: 'Selected account result' }])
      expect(upstream.calls.at(-1)).toMatchObject({
        authorization: `Bearer ${canary}`,
        arguments: { query: 'rollback to SQLite' },
      })
      await server.stop()
    } else {
      const invalidBinding = join(installation.directory, 'invalid-credential.pby')
      await transformArtifact(archive, invalidBinding, restoreBackupSecret, ({ components }) => {
        const snapshot = JSON.parse(components[2]?.toString('utf8') ?? '')
        const row = snapshot.connection.find((row: { id: string }) => row.id === connectionId)
        const envelope = JSON.parse(row.encrypted_credential)
        envelope[2] = Buffer.alloc(16).toString('base64')
        row.encrypted_credential = JSON.stringify(envelope)
        components[2] = Buffer.from(JSON.stringify(snapshot))
      })
      expect(
        (await restore(destination, target.url, restoreBackupSecret, invalidBinding)).stderr,
      ).toContain('CREDENTIAL_UNAVAILABLE')
      await expect(access(destination)).rejects.toMatchObject({ code: 'ENOENT' })
    }

    const before = upstream.calls.length
    const restored = await restore()
    expect(restored.code, restored.stderr).toBe(0)
    const report = restoreReportSchema.parse(JSON.parse(restored.stdout))
    expect(report).toMatchObject({
      installationId: original.installationId,
      collaborative: { operator: 'local-setup-required' },
      resetCounts: {
        installation_operator: 1,
        user_client_authorization: 1,
        ...(archivedBot && { bot_token: 1 }),
        ...(!fromSqlite &&
          !retainedLauncher && { collaborative_invitation: 2, workspace_invitation_consent: 1 }),
      },
    })
    if (oauthId) {
      expect(report.resetCounts.upstream_oauth).toBe(2)
      expect(report.connections.find(({ id }) => id === oauthId)).toMatchObject({
        category: 'oauth-fresh-consent',
        state: 'review-required',
        issuer: 'https://mcp.notion.com',
      })
      expect(restored.stdout).not.toContain('secret-canary')
    }
    if (slackPath) {
      const slackId = slackPath.split('/').at(-1)
      expect(report.connections.find(({ id }) => id === slackId)).toMatchObject({
        category: 'oauth-fresh-consent',
        newCallback: slackCallback,
      })
    }
    expect(restored.stdout).not.toContain(canary)
    expect(restored.stdout).not.toContain(triggerKey)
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
    if (fromSqlite) {
      const wrongMode = await restore(
        damagedDestination,
        target.url,
        restoreBackupSecret,
        restoredArchive,
      )
      expect(wrongMode.stderr).toContain('BACKUP_UNSUPPORTED')
    }
    const refusedHistory = await cli(
      restoreFlags(damagedDestination, damagedHistory, false),
      target.url,
      restoreBackupSecret,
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
    if (archivedBot) {
      const response = await dashboard.request('/mcp', {
        headers: { Authorization: `Bearer ${archivedBot.token}` },
      })
      expect(response.status).toBe(401)
    }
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
    await visitPersonalWorkspace(freshPage)
    await expect(freshPage).toHaveURL(`${dashboard.origin}${personal}`)
    const detailResponse = () =>
      freshPage.request.get(`${dashboard.origin}/api${studio}/connections/${connectionId}`)
    expect((await detailResponse()).ok()).toBe(false)
    const fresh = await authorize(freshPage, 'Fresh PostgreSQL client', target)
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
    const receipt: { acknowledgmentDigest?: unknown; policy?: unknown } = JSON.parse(
      inspected.stdout,
    )
    const acknowledgmentDigest = catalogDigestSchema.parse(receipt.acknowledgmentDigest)
    if (archivedBot) {
      const policy = restoredWorkspacePolicySchema.parse(receipt.policy)
      expect(policy.bots).toEqual([expect.objectContaining({ name: 'Archived Bot' })])
      expect(policy.grants).toContainEqual(
        expect.objectContaining({
          subjectId: policy.bots[0]?.id,
          subjectKind: 'bot',
          connectionId,
          mode: 'all',
        }),
      )
    }
    if (fromSqlite) {
      const policy = restoredWorkspacePolicySchema.parse(receipt.policy)
      const [member] = policy.members
      expect(policy.members).toEqual([
        expect.objectContaining({ email: operator.email, role: 'owner' }),
      ])
      expect(policy.grants).toEqual([
        expect.objectContaining({
          subjectId: member?.id,
          subjectKind: 'member',
          connectionId,
          mode: 'selected',
          selections: {
            [binding.toolId]: expect.objectContaining({
              selectedFingerprint: binding.definitionFingerprint,
            }),
          },
        }),
      ])
    }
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
    if (archivedBot) {
      await freshPage.goto(archivedBot.url)
      const token = await issueBotToken(freshPage, 'Recovered')
      const botClient = new Client({ name: 'Recovered Bot fixture', version: '1' })
      cleanup.push(() => botClient.close())
      await botClient.connect(
        new StreamableHTTPClientTransport(new URL('/mcp', dashboard.origin), {
          fetch: proxyFetch(dashboard),
          requestInit: { headers: { Authorization: `Bearer ${token}` } },
        }),
      )
      expect((await invoke(botClient, 'Bot after restore')).content).toEqual([
        { type: 'text', text: 'Selected account result' },
      ])
    }
    await server.stop()
    server = await serve(destination, target.url)
    expect((await invoke(freshMcp, 'after restart')).content).toEqual([
      { type: 'text', text: 'Selected account result' },
    ])
    if (departedOpenapi) {
      const path = `${studio}/connections/${departedOpenapi.connectionId}`
      const api = `${dashboard.origin}/api${path}`
      await freshPage.goto(dashboard.origin + path)
      await freshPage.getByRole('button', { name: 'Confirm archived binding' }).click()
      await expect(
        freshPage.getByRole('heading', { name: 'Review archived Connection' }),
      ).toHaveCount(0)
      const inspected = await freshPage.request.get(api)
      const saved = await inspected.json()
      expect(saved).toMatchObject({ paused: true, restoreState: 'test-required' })
      const {
        name,
        providerName,
        adapter,
        securityScheme,
        securitySelections,
        endpoint,
        network,
        allowPlaintextCredentials,
        protocolVersion,
        revision,
      } = saved
      const replacement = await freshPage.request.patch(api, {
        headers,
        data: {
          name,
          providerName,
          adapter,
          securityScheme,
          securitySelections,
          endpoint,
          network,
          allowPlaintextCredentials,
          protocolVersion,
          revision,
          credential: { type: 'bearer', secret: 'unverified-trigger-replacement' },
        },
      })
      const refresh = await freshPage.request.post(`${api}/probe`, { headers, data: {} })
      const discovered = await freshMcp.callTool({ name: 'patchbay.search', arguments: {} })
      expect(discovered.structuredContent).toMatchObject({
        items: expect.not.arrayContaining([
          expect.objectContaining({ connectionId: departedOpenapi.connectionId }),
        ]),
      })
      await assertToolDenied(freshMcp, departedOpenapi)
      expect(trigger.requests).toEqual([])
      expect(replacement.status(), await replacement.text()).toBe(409)
      expect(await replacement.json()).toMatchObject({
        error: { code: 'WORKSPACE_REPAIR_UNVERIFIABLE' },
      })
      expect(refresh.status(), await refresh.text()).toBe(409)
      expect(await refresh.json()).toMatchObject({ error: { code: 'WORKSPACE_CONNECTION_PAUSED' } })
      const after = await freshPage.request.get(api)
      expect(await after.json()).toMatchObject({
        paused: true,
        restoreState: 'test-required',
        revision,
      })
    }
    if (triggerPath) {
      await freshPage.goto(`${dashboard.origin}${triggerPath}`)
      await expect(
        freshPage.getByRole('heading', { name: 'Review archived Connection' }),
      ).toBeVisible()
      await freshPage.getByRole('button', { name: 'Confirm archived binding' }).click()
      await freshPage.getByRole('button', { name: 'Refresh tools', exact: true }).click()
      await expect(freshPage.getByRole('status')).toContainText('Tools refreshed.')
      await freshPage.getByRole('link', { name: 'Access', exact: true }).click()
      const grant = freshPage.getByRole('row').filter({ hasText: operator.email })
      await grant.getByRole('button', { name: 'Edit grant' }).click()
      await freshPage.getByRole('radio', { name: 'All tools', exact: true }).check()
      await freshPage.getByRole('button', { name: 'Save grant' }).click()
      await expect(grant.getByText('All tools', { exact: true })).toBeVisible()
      const target = await findTool(
        freshMcp,
        triggerPath.split('/').at(-1) ?? '',
        triggerListRunsTool,
      )
      const result = await freshMcp.callTool({
        name: 'patchbay.call',
        arguments: { ...target, arguments: {} },
      })
      expect(result.structuredContent).toEqual({ data: [] })
      expect(trigger.requests).toMatchObject([
        { url: '/api/v1/runs', headers: { authorization: `Bearer ${triggerKey}` } },
      ])
    }
    if (oauthPath) {
      await freshPage.goto(`${dashboard.origin}${oauthPath}`)
      await expect(
        freshPage.getByRole('heading', { name: 'Review archived Connection' }),
      ).toBeVisible()
      await freshPage.getByRole('button', { name: 'Confirm archived binding' }).click()
      await freshPage.getByRole('link', { name: 'Authentication', exact: true }).click()
      const oauthStatus = await freshPage.request.get(`${dashboard.origin}/api${oauthPath}/oauth`)
      expect(await oauthStatus.json()).toMatchObject({ connected: false, needsApp: false })
      expect(provider.traffic.filter(({ path }) => path === '/token')).toHaveLength(1)
      await consentWorkspaceOAuth(freshPage, provider)
      await freshPage.getByRole('button', { name: 'Confirm Connection' }).click()
      await expect(freshPage.getByText('Connected with OAuth')).toBeVisible()
      await freshPage.getByRole('link', { name: 'Overview', exact: true }).click()
      await freshPage.getByRole('button', { name: 'Refresh tools', exact: true }).click()
      await expect(freshPage.getByRole('status')).toContainText('Tools refreshed.')
    }
    if (slackPath) {
      await freshPage.goto(`${dashboard.origin}${slackPath}`)
      await expect(freshPage.getByText(slackCallback, { exact: true })).toBeVisible()
      await freshPage.getByRole('button', { name: 'Confirm archived binding' }).click()
      await freshPage.getByRole('link', { name: 'Authentication', exact: true }).click()
      const status = await freshPage.request.get(`${dashboard.origin}/api${slackPath}/oauth`)
      const oauthStatus = await status.json()
      expect(oauthStatus).toMatchObject({ callback: slackCallback, needsApp: false })
    }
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
}

for (const scenario of [
  {
    sqlite: false,
    name: 'stopped PostgreSQL backup restores a credential-backed Shared Workspace under fresh authority',
  },
  {
    sqlite: true,
    name: 'stopped SQLite backup migrates a credential-backed Shared Workspace and can roll back an interrupted cutover',
  },
]) {
  test(scenario.name, ({ browser }) => rehearseRestore(browser, scenario.sqlite))
}
