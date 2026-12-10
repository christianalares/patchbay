import {
  skillCreateOutputSchema,
  skillGetOutputSchema,
  skillListOutputSchema,
} from '@patchbay/contracts'
import type { Page } from '@playwright/test'
import { z } from 'zod'
import { openClientGrantAction } from './client-controls.js'
import { friend, operator } from './github-fixture.js'
import { expect } from './installation.js'
import {
  assertToolDenied,
  connectMcp,
  createGrantStudio,
  delegate,
  findTool,
  personalClient,
  personalInstallation,
  selectConsentTool,
} from './personal-mcp-fixture.js'
import { postgresTest as test } from './postgres-installation.js'
import {
  callSkillTool,
  changeSkillsAccess,
  describeSkillTool,
  discoverSkillTools,
  legacySkillScopeId,
  openSkillsAccess,
  skillFiles,
} from './skills-fixture.js'

const clientName = 'Skills Client'

function mcpError(code: string) {
  return { code: -32602, data: { code } }
}

async function setPersonalWorkspaceAllowed(page: Page, allowed: boolean) {
  await page.getByRole('button', { name: 'Edit limit' }).click()
  const editor = page.getByRole('dialog', { name: 'Edit workspace limit' })
  await editor.getByRole('checkbox', { name: 'Personal Workspace' }).setChecked(allowed)
  await editor.getByRole('button', { name: 'Save limit' }).click()
  await expect(editor).toHaveCount(0)
}

test('PostgreSQL Personal Skills save and read a complete bundle through OAuth', async ({
  database,
  page,
  browser,
  installation,
}) => {
  test.setTimeout(90_000)
  const app = await personalInstallation(installation)
  const client = await personalClient(installation.url, clientName)
  try {
    const url = installation.url
    const resource = `${url}/mcp`
    await app.claim(page)
    const personalId = new URL(page.url()).pathname.split('/').at(-1)
    await page.getByRole('link', { name: 'Skills', exact: true }).click()
    await expect(page).toHaveURL(`${url}/skills`)
    await page.reload()
    await expect(
      page.getByText('No skills yet. Ask your agent to create a skill in Patchbay.'),
    ).toBeVisible()

    const studio = await createGrantStudio(page)
    const shared = await app.connect(page, studio, 'Shared Notes', 'shared-skill-fixture')
    await app.probe(page, shared)
    await page.goto(`${url}${studio}/connections/${shared.connectionId}/access`)
    const memberGrant = page
      .getByRole('table', { name: 'Member Connection Grants' })
      .getByRole('row')
      .filter({ hasText: operator.email })
    await memberGrant.getByRole('button', { name: 'Edit grant' }).click()
    await page.getByRole('radio', { name: 'All tools', exact: true }).check()
    await page.getByRole('button', { name: 'Save grant' }).click()
    await expect(memberGrant).toContainText('All tools')

    const tokens = await delegate(page, client, resource, false, () =>
      selectConsentTool(page, 'Shared Notes', 'search'),
    )
    const mcp = await connectMcp(resource, tokens.access_token)
    try {
      const access = await openSkillsAccess(page, url, clientName)
      const clientUrl = page.url()
      const discoveryPage = z.object({
        items: z.array(z.object({ toolName: z.string() })),
        nextCursor: z.string().optional(),
      })
      async function searchBuiltIns(limit: number, cursor?: string) {
        const found = await mcp.callTool({
          name: 'patchbay.search',
          arguments: { kind: 'built-in-tools', limit, cursor },
        })
        return discoveryPage.parse(found.structuredContent)
      }

      await expect(access).toContainText('No access')
      expect(await discoverSkillTools(mcp)).toEqual([])
      expect(await searchBuiltIns(20)).toEqual({ items: [{ toolName: 'connections.list' }] })
      await changeSkillsAccess(page, 'Write')
      const firstBuiltIn = await searchBuiltIns(1)
      expect(firstBuiltIn.nextCursor).toBeDefined()
      const secondBuiltIn = await searchBuiltIns(1, firstBuiltIn.nextCursor)
      expect(secondBuiltIn.items).toHaveLength(1)
      expect(secondBuiltIn.items).not.toEqual(firstBuiltIn.items)

      const list = await describeSkillTool(mcp, 'skills.list')
      const create = await describeSkillTool(mcp, 'skills.create')
      const get = await describeSkillTool(mcp, 'skills.get')
      const sync = await describeSkillTool(mcp, 'skills.sync')
      expect(create.description).toContain('skills.sync')
      expect(await callSkillTool(mcp, sync)).toMatchObject({ version: 1 })
      const sharedTool = await findTool(mcp, shared.connectionId, 'search')
      const emptyResult = await callSkillTool(mcp, list)
      const empty = skillListOutputSchema.parse(emptyResult)
      expect(empty).toEqual({
        version: 1,
        installationId: expect.any(String),
        scopeId: expect.any(String),
        workspaceId: personalId,
        status: 'enabled',
        entries: [],
        complete: true,
        localSyncPrefix: null,
      })

      const created = await callSkillTool(mcp, create, { files: skillFiles })
      const saved = skillCreateOutputSchema.parse(created)
      expect(saved).toEqual({
        skillId: expect.any(String),
        workspaceId: personalId,
        name: 'memories-fixture',
        description: 'Save a fixture note.',
        revision: 1,
        enabled: true,
        dashboardUrl: `${url}/skills/${saved.skillId}`,
      })
      const pinned = { skillId: saved.skillId, revision: 1 }
      const result = await callSkillTool(mcp, get, pinned)
      const bundle = skillGetOutputSchema.parse(result)
      expect(bundle).toEqual({
        ...saved,
        version: 1,
        installationId: empty.installationId,
        scopeId: empty.scopeId,
        files: skillFiles,
      })

      await page.goto(saved.dashboardUrl)
      const tree = page.getByRole('navigation', { name: 'Skill library' })
      const root = tree.getByRole('link', { name: 'memories-fixture' })
      const viewer = page.getByRole('region', { name: 'Read-only file viewer' })
      await expect(root).toHaveAttribute('aria-current', 'page')
      await expect(page.getByRole('heading', { name: 'memories-fixture' })).toBeVisible()
      await expect(page.getByText('Save a fixture note.', { exact: true })).toBeVisible()
      await expect(viewer.getByRole('heading', { name: 'SKILL.md' })).toBeVisible()
      const treeBox = await tree.boundingBox()
      const viewerBox = await viewer.boundingBox()
      expect(viewerBox?.x).toBeGreaterThan(treeBox?.x ?? 0)
      expect(await viewer.locator('code').textContent()).toBe(skillFiles[0]?.content)
      const agents = tree.getByRole('button', { name: 'agents', exact: true })
      const openAiFile = tree.getByRole('button', { name: 'openai.yaml' })
      await agents.hover()
      await expect(agents).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await openAiFile.click()
      await expect(viewer.getByRole('heading', { name: 'openai.yaml' })).toBeVisible()
      await expect(viewer.locator('code')).toContainText('display_name: "memories-fixture"')
      await expect(openAiFile).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await viewer.getByRole('heading', { name: 'openai.yaml' }).hover()
      const unselectedFile = tree.getByRole('button', { name: 'SKILL.md', exact: true })
      await expect
        .poll(async () => {
          const [folderColor, selectedColor, unselectedColor] = await Promise.all([
            agents.evaluate((element) => getComputedStyle(element).color),
            openAiFile.evaluate((element) => getComputedStyle(element).color),
            unselectedFile.evaluate((element) => getComputedStyle(element).color),
          ])
          return folderColor === selectedColor && selectedColor !== unselectedColor
        })
        .toBe(true)
      await agents.click()
      await expect(openAiFile).toBeHidden()
      await agents.click()
      await expect(openAiFile).toHaveAttribute('aria-current', 'true')

      await tree.getByRole('button', { name: 'Collapse memories-fixture' }).click()
      await expect(openAiFile).toBeHidden()
      await tree.getByRole('button', { name: 'Expand memories-fixture' }).click()
      await expect(openAiFile).toBeVisible()
      await expect(viewer.getByRole('heading', { name: 'openai.yaml' })).toBeVisible()
      await expect(root).toHaveAttribute('aria-current', 'page')
      await expect(root).toHaveAttribute('aria-expanded', 'true')

      const invalidFiles = [
        { path: 'agents/../openai.yaml', encoding: 'utf-8', content: 'invalid' },
        { path: 'Agents/other.yaml', encoding: 'utf-8', content: 'case collision' },
        { path: 'agents', encoding: 'utf-8', content: 'file in place of folder' },
        { path: 'aux.txt', encoding: 'utf-8', content: 'reserved' },
        { path: 'e\u0301.txt', encoding: 'utf-8', content: 'non-NFC' },
        { path: 'notes.txt', encoding: 'base64', content: 'YQ' },
        { path: 'notes.txt', encoding: 'utf-8', content: '\ud800' },
        {
          path: 'notes.txt',
          encoding: 'base64',
          content: Buffer.alloc(160 * 1024).toString('base64'),
        },
      ]
      for (const file of invalidFiles) {
        await expect(
          callSkillTool(mcp, create, { files: [...skillFiles, file] }),
        ).rejects.toMatchObject(mcpError('INPUT_INVALID'))
      }
      await expect(
        callSkillTool(mcp, create, {
          files: [
            ...skillFiles,
            { path: 'Straße/first', encoding: 'utf-8', content: 'first' },
            { path: 'Straẞe/second', encoding: 'utf-8', content: 'second' },
          ],
        }),
      ).rejects.toMatchObject(mcpError('INPUT_INVALID'))
      for (const invalid of ['name: duplicate', 'metadata: *alias', 'metadata: !custom value']) {
        const content = skillFiles[0]?.content.replace('\n---\n', `\n${invalid}\n---\n`)
        await expect(
          callSkillTool(mcp, create, { files: [{ ...skillFiles[0], content }] }),
        ).rejects.toMatchObject(mcpError('INPUT_INVALID'))
      }
      await expect(callSkillTool(mcp, create, { files: skillFiles })).rejects.toMatchObject(
        mcpError('SKILL_NAME_CONFLICT'),
      )
      await expect(callSkillTool(mcp, get, { ...pinned, revision: 2 })).rejects.toMatchObject(
        mcpError('SKILL_REVISION_CHANGED'),
      )
      expect(await callSkillTool(mcp, list)).toMatchObject({ entries: [saved], complete: true })

      const binary = { path: 'references/fixture.bin', encoding: 'base64', content: 'AP+A' }
      const secondFiles = [
        {
          ...skillFiles[0],
          content:
            '---\r\nname: binary-fixture\r\ndescription: "Grüße"\r\n---\r\nKeep this text.\r\n',
        },
        binary,
      ]
      const secondResult = await callSkillTool(mcp, create, { files: secondFiles, enabled: true })
      const second = skillCreateOutputSchema.parse(secondResult)
      expect(await callSkillTool(mcp, get, { skillId: second.skillId, revision: 1 })).toMatchObject(
        { files: secondFiles },
      )
      await page.reload()
      await tree.getByRole('link', { name: 'binary-fixture' }).click({ timeout: 5000 })
      await expect(viewer.getByRole('heading', { name: 'SKILL.md' })).toBeVisible()
      await tree.getByRole('button', { name: 'fixture.bin' }).click()
      await expect(viewer).toContainText('fixture.bin')
      await expect(viewer).toContainText('BIN file')
      await expect(viewer).toContainText('3 bytes')

      const firstResult = await callSkillTool(mcp, list, { limit: 1 })
      const first = skillListOutputSchema.parse(firstResult)
      expect(first).toMatchObject({ complete: false, nextCursor: expect.any(String) })
      const last = await callSkillTool(mcp, list, { limit: 1, cursor: first.nextCursor })
      const ordered = [
        { ...saved, localSyncName: 'memories-fixture' },
        { ...second, localSyncName: 'binary-fixture' },
      ].sort((a, b) => a.skillId.localeCompare(b.skillId))
      expect(first.entries).toEqual(ordered.slice(0, 1))
      expect(last).toEqual({ ...empty, entries: ordered.slice(1) })
      await expect(
        callSkillTool(mcp, list, { limit: 1, cursor: `${first.nextCursor}.extra` }),
      ).rejects.toMatchObject(mcpError('SKILL_CATALOG_CHANGED'))
      await expect(callSkillTool(mcp, list, { cursor: 'x'.repeat(4097) })).rejects.toMatchObject(
        mcpError('SKILL_CATALOG_CHANGED'),
      )
      await expect(
        callSkillTool(mcp, list, { limit: 2, cursor: first.nextCursor }),
      ).rejects.toMatchObject(mcpError('SKILL_CATALOG_CHANGED'))
      const third = await callSkillTool(mcp, create, {
        files: [
          {
            ...skillFiles[0],
            content: '---\nname: third-fixture\ndescription: Test catalog changes.\n---\n',
          },
        ],
      })
      expect(third).toMatchObject({ name: 'third-fixture' })
      await expect(
        callSkillTool(mcp, list, { limit: 1, cursor: first.nextCursor }),
      ).rejects.toMatchObject(mcpError('SKILL_CATALOG_CHANGED'))

      await page.goto(clientUrl)
      await changeSkillsAccess(page, 'Read')
      await expect(searchBuiltIns(1, firstBuiltIn.nextCursor)).rejects.toMatchObject(
        mcpError('SEARCH_CHANGED'),
      )
      expect((await discoverSkillTools(mcp)).map(({ toolName }) => toolName).sort()).toEqual([
        'skills.get',
        'skills.list',
        'skills.sync',
      ])
      await assertToolDenied(mcp, create)
      expect(await callSkillTool(mcp, get, pinned)).toEqual(bundle)
      await changeSkillsAccess(page, 'No access')
      expect(await discoverSkillTools(mcp)).toEqual([])
      await assertToolDenied(mcp, list)
      await assertToolDenied(mcp, get)
      await assertToolDenied(mcp, sync)
      await expect(
        callSkillTool(mcp, get, { ...pinned, format: 'install-v1' }),
      ).rejects.toMatchObject(mcpError('TOOL_UNAVAILABLE'))
      await expect(
        mcp.callTool({
          name: 'patchbay.call',
          arguments: { ...sharedTool, arguments: { query: 'shared note' } },
        }),
      ).resolves.toMatchObject({
        content: [{ type: 'text', text: 'Selected account result' }],
      })

      await changeSkillsAccess(page, 'Write')
      await setPersonalWorkspaceAllowed(page, false)
      await expect(access).toContainText('Write')
      await expect(page.getByText('Paused by the Workspace limit')).toBeVisible()
      expect(await discoverSkillTools(mcp)).toEqual([])
      await assertToolDenied(mcp, list)
      await assertToolDenied(mcp, get)
      await assertToolDenied(mcp, sync)
      await assertToolDenied(mcp, create)
      await setPersonalWorkspaceAllowed(page, true)
      expect(await callSkillTool(mcp, get, pinned)).toEqual(bundle)

      const sharedRow = page.getByRole('row').filter({ hasText: 'Shared Notes' })
      await openClientGrantAction(sharedRow, 'Remove grant')
      await page
        .getByRole('alertdialog', { name: 'Remove grant?' })
        .getByRole('button', { name: 'Remove grant', exact: true })
        .click()
      await expect(sharedRow).toHaveCount(0)
      const priorCalls = app.upstream.calls.length
      await assertToolDenied(mcp, sharedTool)
      expect(app.upstream.calls).toHaveLength(priorCalls)
      expect(await callSkillTool(mcp, get, pinned)).toEqual(bundle)

      const authorizationId = await database.query(
        "SELECT id FROM user_client_authorization WHERE label = 'Skills Client'",
      )
      expect(authorizationId).toMatch(/^[a-zA-Z0-9_-]+$/)
      const legacyScopeId = legacySkillScopeId(empty.installationId, authorizationId, resource)
      await expect(
        callSkillTool(mcp, sync, { legacyScopeIds: [legacyScopeId] }),
      ).resolves.toMatchObject({ legacyScopes: { matchedScopeIds: [legacyScopeId] } })

      const other = await browser.newPage()
      const otherClient = await personalClient(url, 'Other Skills Client')
      try {
        app.github.select(friend)
        await app.github.intercept(other.context())
        const otherTokens = await delegate(other, otherClient, resource, true)
        const otherMcp = await connectMcp(resource, otherTokens.access_token)
        try {
          await openSkillsAccess(other, url, 'Other Skills Client')
          await changeSkillsAccess(other, 'Write')
          const otherGet = await describeSkillTool(otherMcp, 'skills.get')
          const otherList = await describeSkillTool(otherMcp, 'skills.list')
          const otherSync = await describeSkillTool(otherMcp, 'skills.sync')
          const otherCatalog = await callSkillTool(otherMcp, otherList)
          expect(otherCatalog).toMatchObject({ complete: true, entries: [] })
          expect(otherCatalog).not.toMatchObject({ scopeId: empty.scopeId })
          await expect(
            callSkillTool(otherMcp, otherSync, { legacyScopeIds: [legacyScopeId] }),
          ).resolves.toMatchObject({ legacyScopes: { matchedScopeIds: [] } })
          await expect(
            callSkillTool(otherMcp, otherGet, { ...pinned, format: 'install-v1' }),
          ).rejects.toMatchObject(mcpError('TOOL_UNAVAILABLE'))
          await other.goto(saved.dashboardUrl)
          await expect(other.getByRole('alert')).toContainText(
            'Skill not found in your Personal Workspace',
          )
        } finally {
          await otherMcp.close()
        }
      } finally {
        await otherClient.close()
        await other.close()
      }

      await app.restart()
      expect(await callSkillTool(mcp, get, pinned)).toEqual(bundle)
      expect(await callSkillTool(mcp, list)).toMatchObject({
        entries: expect.arrayContaining([{ ...saved, localSyncName: 'memories-fixture' }]),
        complete: true,
      })
    } finally {
      await mcp.close()
    }
  } finally {
    await client.close()
    await app.close()
  }
})
