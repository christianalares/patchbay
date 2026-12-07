import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { restoreReportSchema } from '@patchbay/contracts'
import type { Page } from '@playwright/test'
import {
  assertToolDenied,
  connectMcp,
  delegate,
  findOnlyTool,
  personalClient,
  selectConsentTool,
} from './personal-mcp-fixture.js'
import { createPostgresDatabase, postgresBin } from './postgres-installation.js'
import { damageSnapshot, transformArtifact } from './restore-artifact.js'
import { restoreBackupSecret } from './restore-fixture.js'
import { createBot, issueBotToken, setBotGrant } from './retained-bot-fixture.js'
import { createSharedWorkspace, workspaceInstallation } from './workspace-installation.js'
import { visitPersonalWorkspace } from './workspace-navigation.js'

async function expectBearerRejected(resource: string, token: string) {
  const response = await fetch(resource, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  })
  expect(response.status).toBe(401)
}

import { friend, operator } from './github-fixture.js'
import { availableLoopbackPort, createInstallation, expect, test } from './installation.js'

const retiredFlags = [
  '--public-bot',
  '11111111-1111-4111-8111-111111111111',
  '--public-origin',
  'https://retired.example',
]

test('retired Bot-only flags fail before readiness', async ({ installation }) => {
  const endpoint = await createInstallation()
  try {
    for (const flags of [
      retiredFlags,
      [`--public-bot=${retiredFlags[1]}`, ...retiredFlags.slice(2)],
    ]) {
      const result = await installation
        .launch([
          'serve',
          '--data-dir',
          installation.dataDir,
          '--port',
          String(installation.port),
          '--public-port',
          String(endpoint.port),
          ...flags,
        ])
        .result()
      expect(result.code).toBe(1)
      expect(result.stderr).toMatch(
        /CONFIG_INVALID.*Remove --public-bot, --public-origin and --public-port.*proxy mapping.*collaborative OAuth endpoint/s,
      )
      await expect(fetch(`${installation.url}/health/ready`)).rejects.toThrow()
      await expect(fetch(`${endpoint.url}/mcp`)).rejects.toThrow()
    }
  } finally {
    await endpoint.dispose()
  }
})

const launcher = process.env.PATCHBAY_PRE_CLIENT_GRANTS_LAUNCHER

for (const backend of ['SQLite', 'PostgreSQL']) {
  test(`${backend} cutover retires Bot credentials and preserves OAuth discovery, dispatch and refresh`, async ({
    page,
  }) => {
    test.skip(!launcher, 'Set PATCHBAY_PRE_CLIENT_GRANTS_LAUNCHER to the retained release.')
    test.skip(backend === 'PostgreSQL' && !postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
    test.setTimeout(75_000)
    const database = backend === 'PostgreSQL' ? await createPostgresDatabase() : undefined
    const installation = await createInstallation(
      database ? { PATCHBAY_DATABASE_URL: database.url } : {},
    )
    const cleanup: Array<() => Promise<unknown>> = []
    try {
      const app = await workspaceInstallation(installation, undefined, launcher)
      cleanup.push(app.close)
      const workspace = await app.claim(page)
      const connectionId = await app.connect(page, workspace, 'Retained notes')
      await app.probe(page, workspace, connectionId)
      await page.goto(installation.url + workspace)
      await createBot(page, 'Retired automation')
      const botUrl = page.url()
      const botId = new URL(botUrl).pathname.split('/').at(-1) ?? ''
      const bot = await issueBotToken(page, 'Retired credential')
      const access = `${installation.url}${workspace}/connections/${connectionId}/access`
      await page.goto(access)
      await setBotGrant(page, 'Retired automation')

      const client = await personalClient(installation.url, 'Retained OAuth')
      cleanup.push(client.close)
      const tokens = await delegate(page, client, app.resource)
      const mcp = await connectMcp(app.resource, tokens.access_token)
      cleanup.push(mcp.close.bind(mcp))
      const tool = await findOnlyTool(mcp, { connectionId })
      const call = {
        name: 'patchbay.call',
        arguments: { ...tool, arguments: { query: 'retained' } },
      }
      const old = await connectMcp(app.resource, bot)
      cleanup.push(old.close.bind(old))
      expect((await old.callTool(call)).content).toEqual([
        { type: 'text', text: 'Selected account result' },
      ])
      expect((await mcp.callTool(call)).content).toEqual([
        { type: 'text', text: 'Selected account result' },
      ])

      await app.stop()
      const publicPort = await availableLoopbackPort()
      const flags = [
        '--public-bot',
        botId,
        '--public-origin',
        'https://retired.example',
        '--public-port',
        String(publicPort),
      ]
      if (!database) {
        const previous = app.launch(flags, undefined, launcher)
        await previous.ready()
        await previous.stop()
      }
      const refused = await app.launch(flags).result()
      expect(refused.code).toBe(1)
      expect(refused.stderr).toContain('collaborative OAuth endpoint')
      await expect(fetch(`${installation.url}/health/ready`)).rejects.toThrow()
      await expect(fetch(`http://127.0.0.1:${publicPort}/mcp`)).rejects.toThrow()
      app.upstream.calls.length = 0
      await app.restart()
      await expectBearerRejected(app.resource, bot)
      expect(app.upstream.calls).toEqual([])
      expect(await findOnlyTool(mcp, { connectionId })).toEqual(tool)
      const refreshed = await client.refresh(tokens.refresh_token, app.resource)
      expect(refreshed.status, await refreshed.clone().text()).toBe(200)
      const latest = await refreshed.json()
      const next = await connectMcp(app.resource, latest.access_token)
      cleanup.push(next.close.bind(next))
      expect((await next.callTool(call)).content).toEqual([
        { type: 'text', text: 'Selected account result' },
      ])
      expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
        { authorization: 'Bearer Retained notes', arguments: { query: 'retained' } },
      ])

      await page.goto(`${installation.url}/clients?tab=bots`)
      await expect(page.getByRole('heading', { name: 'Clients' })).toBeVisible()
      await expect(page.getByText('Retained OAuth', { exact: true })).toBeVisible()
      await expect(page.getByRole('tab', { name: 'Bots' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Create Bot' })).toHaveCount(0)
      expect((await page.goto(botUrl))?.status()).toBe(404)
      await page.goto(access)
      await expect(page.getByRole('table', { name: 'Bot Connection Grants' })).toHaveCount(0)
      await app.stop()
    } finally {
      await Promise.allSettled(cleanup.reverse().map((close) => close()))
      await installation.dispose()
      await database?.dispose()
    }
  })
}

async function grantMember(page: Page) {
  const row = page.getByRole('row').filter({ hasText: friend.email })
  await row.getByRole('button', { name: 'Edit grant' }).click()
  await page.getByRole('radio', { name: 'All tools', exact: true }).check()
  await page.getByRole('button', { name: 'Save grant' }).click()
  await expect(row.getByText('All tools', { exact: true })).toBeVisible()
}

for (const backend of ['SQLite', 'PostgreSQL']) {
  test(`${backend} stopped recovery discards Bots and preserves pending Workspace review`, async ({
    browser,
    page,
  }) => {
    test.skip(!launcher, 'Set PATCHBAY_PRE_CLIENT_GRANTS_LAUNCHER to the retained release.')
    test.skip(backend === 'PostgreSQL' && !postgresBin, 'Set PATCHBAY_TEST_POSTGRES_BIN.')
    test.setTimeout(110_000)
    const source = backend === 'PostgreSQL' ? await createPostgresDatabase() : undefined
    const target = backend === 'PostgreSQL' ? await createPostgresDatabase() : undefined
    const pending = backend === 'PostgreSQL' ? await createPostgresDatabase() : undefined
    const installation = await createInstallation(
      source ? { PATCHBAY_DATABASE_URL: source.url } : {},
    )
    const colleague = await browser.newContext()
    const cleanup: Array<() => Promise<unknown>> = [() => colleague.close()]
    const environment = (database: typeof target): Record<string, string> => {
      return database ? { PATCHBAY_DATABASE_URL: database.url } : {}
    }
    try {
      const app = await workspaceInstallation(installation, undefined, launcher)
      cleanup.push(app.close)
      const { directory, url } = installation
      await app.claim(page)
      const workspace = await createSharedWorkspace(page, 'Recovered studio')
      const member = await colleague.newPage()
      await app.invite(page, member, workspace, friend, 'Workspace Member')
      const connectionId = await app.connect(page, workspace, 'Recovered notes')
      await app.probe(page, workspace, connectionId)
      await page.goto(url + workspace)
      await createBot(page, 'Archived automation')
      const token = await issueBotToken(page, 'Archived credential')
      const connection = `${url}${workspace}/connections/${connectionId}`
      await page.goto(`${connection}/access`)
      await setBotGrant(page, 'Archived automation')
      await grantMember(page)
      const archived = await personalClient(url, 'Archived OAuth')
      cleanup.push(archived.close)
      const tokens = await delegate(member, archived, app.resource)
      const mcp = await connectMcp(app.resource, tokens.access_token)
      cleanup.push(mcp.close.bind(mcp))
      const tool = await findOnlyTool(mcp, { connectionId })
      await app.stop()

      const backup = join(directory, 'historical.pby')
      const exported = await installation
        .launch(
          [
            'backup',
            'export',
            '--data-dir',
            installation.dataDir,
            '--output',
            backup,
            '--backup-secret-stdin',
          ],
          false,
          restoreBackupSecret,
          {},
          launcher,
        )
        .result()
      expect(exported.code, exported.stderr).toBe(0)
      function restore(
        dataDir: string,
        database: typeof target,
        archive: string,
        retained?: string,
      ) {
        return installation
          .launch(
            [
              'backup',
              'restore',
              '--input',
              archive,
              '--data-dir',
              dataDir,
              '--origin',
              url,
              '--backup-secret-stdin',
              '--yes',
              '--json',
            ],
            false,
            restoreBackupSecret,
            environment(database),
            retained,
          )
          .result()
      }

      const destination = join(directory, 'restored')
      const restored = await restore(destination, target, backup)
      expect(restored.code, restored.stderr).toBe(0)
      const report = restoreReportSchema.parse(JSON.parse(restored.stdout))
      const [policy] = report.collaborative?.workspaces ?? []
      expect(policy).toMatchObject({
        name: 'Recovered studio',
        state: 'review-required',
        bots: [],
        connections: [{ id: connectionId, name: 'Recovered notes' }],
        members: expect.arrayContaining([expect.objectContaining({ email: friend.email })]),
        grants: [{ connectionId, subjectKind: 'member', mode: 'all' }],
      })
      expect(restored.stdout).not.toContain('Archived automation')
      expect(restored.stdout.includes(token)).toBe(false)

      const invalid = join(directory, 'forged.pby')
      await transformArtifact(backup, invalid, restoreBackupSecret, ({ components }) => {
        if (!source) {
          return damageSnapshot(
            components,
            join(directory, 'forged.sqlite'),
            "UPDATE bot_token SET suffix = 'invalid-suffix'",
          )
        }
        const snapshot = JSON.parse(components[2]?.toString() ?? '')
        snapshot.bot_token[0].suffix = 'invalid-suffix'
        components[2] = Buffer.from(JSON.stringify(snapshot))
      })
      // Use the destination that is still empty on both backends.
      const refusedDirectory = join(directory, 'invalid')
      const refused = await restore(refusedDirectory, pending, invalid)
      expect(refused.stderr).toContain('BACKUP_INVALID')
      await expect(access(refusedDirectory)).rejects.toMatchObject({ code: 'ENOENT' })

      const pendingDir = join(directory, 'pending')
      const oldRestore = await restore(pendingDir, pending, backup, launcher)
      expect(oldRestore.code, oldRestore.stderr).toBe(0)
      const review = (dataDir: string, database: typeof target, extra: string[] = []) => {
        return installation
          .launch(
            [
              'backup',
              'review-workspace',
              '--data-dir',
              dataDir,
              '--workspace',
              workspace.split('/').at(-1) ?? '',
              '--json',
              ...extra,
            ],
            false,
            undefined,
            environment(database),
          )
          .result()
      }
      const previous = await review(pendingDir, pending)
      expect(previous.code, previous.stderr).toBe(0)
      const before = JSON.parse(previous.stdout)
      expect(before.policy.bots).toEqual([expect.objectContaining({ name: 'Archived automation' })])

      const upgraded = app.launchRestored(pendingDir, [], environment(pending))
      await upgraded.ready()
      await expectBearerRejected(app.resource, token)
      await upgraded.stop()

      const migrated = await review(pendingDir, pending)
      expect(migrated.code, migrated.stderr).toBe(0)
      const after = JSON.parse(migrated.stdout)
      expect(after.policy).toEqual(policy)
      expect(after.acknowledgmentDigest).not.toBe(before.acknowledgmentDigest)
      const stale = await review(pendingDir, pending, [
        '--acknowledge',
        before.acknowledgmentDigest,
      ])
      expect(stale.stderr).toContain('RESTORE_REVIEW_REQUIRED')
      const approved = await review(pendingDir, pending, [
        '--acknowledge',
        after.acknowledgmentDigest,
      ])
      expect(approved.code, approved.stderr).toBe(0)
      expect(JSON.parse(approved.stdout).policy.state).toBe('reviewed')

      const freshPolicy = await review(destination, target)
      expect(freshPolicy.code, freshPolicy.stderr).toBe(0)
      const freshDigest = JSON.parse(freshPolicy.stdout).acknowledgmentDigest
      const reviewed = await review(destination, target, ['--acknowledge', freshDigest])
      expect(reviewed.code, reviewed.stderr).toBe(0)
      const codeFile = join(directory, 'restored-setup')
      const setup = await installation
        .launch(
          ['operator', 'setup', '--data-dir', destination, '--output', codeFile],
          false,
          undefined,
          environment(target),
        )
        .result()
      expect(setup.code, setup.stderr).toBe(0)
      const fresh = app.launchRestored(destination, [], environment(target))
      app.upstream.calls.length = 0
      await fresh.ready()
      await expectBearerRejected(app.resource, token)
      await expectBearerRejected(app.resource, tokens.access_token)
      expect((await archived.refresh(tokens.refresh_token, app.resource)).ok).toBe(false)
      expect(app.upstream.calls).toEqual([])
      app.github.select(operator)
      await app.claim(page, codeFile)
      await page.goto(connection)
      await expect(page.getByRole('heading', { name: 'Review archived Connection' })).toBeVisible()
      await page.getByRole('button', { name: 'Confirm archived binding' }).click()
      await expect(page.getByRole('heading', { name: 'Review archived Connection' })).toHaveCount(0)

      app.github.select(friend)
      await member.goto(`${url}/login`)
      await member.getByRole('button', { name: 'Sign in with GitHub' }).click()
      await visitPersonalWorkspace(member)
      const next = await personalClient(url, 'Fresh OAuth')
      cleanup.push(next.close)
      const beforeRepair = await delegate(member, next, app.resource)
      const early = await connectMcp(app.resource, beforeRepair.access_token)
      cleanup.push(early.close.bind(early))
      await assertToolDenied(early, tool)
      expect(app.upstream.calls).toEqual([])
      await app.probe(page, workspace, connectionId)
      await assertToolDenied(early, tool)
      const freshTokens = await delegate(member, next, app.resource, false, (consent) => {
        return selectConsentTool(consent, 'Recovered notes', 'search')
      })
      const authorized = await connectMcp(app.resource, freshTokens.access_token)
      cleanup.push(authorized.close.bind(authorized))
      const selected = await findOnlyTool(authorized, { connectionId })
      const called = await authorized.callTool({
        name: 'patchbay.call',
        arguments: { ...selected, arguments: { query: 'restored call' } },
      })
      expect(called.content).toEqual([{ type: 'text', text: 'Selected account result' }])
      expect(app.upstream.calls.filter(({ method }) => method === 'tools/call')).toMatchObject([
        { authorization: 'Bearer Recovered notes', arguments: { query: 'restored call' } },
      ])
      await fresh.stop()
    } finally {
      await Promise.allSettled(cleanup.reverse().map((close) => close()))
      await installation.dispose()
      await Promise.all([source?.dispose(), target?.dispose(), pending?.dispose()])
    }
  })
}
