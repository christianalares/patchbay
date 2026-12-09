import { join } from 'node:path'
import {
  builtInPatchbayConnection,
  skillCreateOutputSchema,
  skillGetOutputSchema,
  skillListOutputSchema,
  skillSetStatusOutputSchema,
} from '@patchbay/contracts'
import { expect, postgresTestStorage } from './installation.js'
import {
  assertToolDenied,
  connectMcp,
  delegate,
  findTool,
  personalClient,
  personalInstallation,
} from './personal-mcp-fixture.js'
import { createPostgresDatabase, postgresTest as test } from './postgres-installation.js'
import { restoreBackupSecret } from './restore-fixture.js'
import {
  callSkillTool,
  changeSkillsAccess,
  describeSkillTool,
  discoverSkillTools,
  openSkillsAccess,
  skillFiles,
} from './skills-fixture.js'

const clientName = 'Skill Status Client'

function mcpError(code: string) {
  return { code: -32602, data: { code } }
}

test('PostgreSQL Skills manage status on the dashboard and the same OAuth authorization', async ({
  page,
  installation,
}) => {
  test.setTimeout(90_000)
  const { url } = installation
  const app = await personalInstallation(installation)
  const client = await personalClient(url, clientName)
  const resource = `${url}/mcp`
  try {
    await app.claim(page)
    const tokens = await delegate(page, client, resource)
    const mcp = await connectMcp(resource, tokens.access_token)
    try {
      await openSkillsAccess(page, url, clientName)
      await changeSkillsAccess(page, 'Write')
      const create = await describeSkillTool(mcp, 'skills.create')
      const list = await describeSkillTool(mcp, 'skills.list')
      const get = await describeSkillTool(mcp, 'skills.get')
      const setStatus = await findTool(mcp, builtInPatchbayConnection.id, 'skills.set_status')
      const { connectionId, toolId } = setStatus
      const described = await mcp.callTool({
        name: 'patchbay.describe',
        arguments: { connectionId, toolId },
      })
      expect(described.structuredContent).toMatchObject({
        toolName: 'skills.set_status',
        classification: { value: 'mutating', provenance: 'release' },
      })
      const created = await callSkillTool(mcp, create, { files: skillFiles })
      const saved = skillCreateOutputSchema.parse(created)
      expect(saved).toMatchObject({ enabled: true, revision: 1 })

      const tree = page.getByRole('navigation', { name: 'Skill library' })
      const filter = tree.getByRole('navigation', { name: 'Skill status' })
      const enabledSwitch = page.getByRole('switch', { name: 'Enabled' })
      const enabledRow = tree.getByRole('link', { name: saved.name, exact: true })
      const disabledRow = tree.getByRole('link', { name: `${saved.name} Disabled`, exact: true })
      await page.goto(saved.dashboardUrl)
      await expect(enabledSwitch).toBeChecked()
      await enabledSwitch.click()
      await expect(enabledSwitch).toHaveAttribute('aria-checked', 'false')
      const target = { skillId: saved.skillId, revision: 2 }
      const disabledRead = { ...target, status: 'disabled' }
      const disabledSummary = { ...saved, revision: 2, enabled: false }
      await expect(callSkillTool(mcp, get, target)).rejects.toMatchObject(
        mcpError('TOOL_UNAVAILABLE'),
      )
      expect(await callSkillTool(mcp, get, disabledRead)).toMatchObject({
        ...disabledSummary,
        files: skillFiles,
      })
      expect(await callSkillTool(mcp, list)).toMatchObject({
        status: 'enabled',
        entries: [],
        complete: true,
      })
      expect(await callSkillTool(mcp, list, { status: 'disabled' })).toMatchObject({
        status: 'disabled',
        entries: [disabledSummary],
        complete: true,
      })
      await expect(callSkillTool(mcp, get, { ...disabledRead, revision: 1 })).rejects.toMatchObject(
        mcpError('SKILL_REVISION_CHANGED'),
      )
      await expect(
        callSkillTool(mcp, setStatus, { ...target, revision: 1, enabled: false }),
      ).rejects.toMatchObject(mcpError('SKILL_REVISION_CHANGED'))
      expect(await callSkillTool(mcp, setStatus, { ...target, enabled: false })).toEqual(
        disabledSummary,
      )

      await page.goto(`${url}/skills`)
      await expect(page.getByText('No skills yet.', { exact: false })).toBeVisible()
      await filter.getByRole('link', { name: 'Disabled', exact: true }).click()
      await expect(disabledRow).toBeVisible()
      await page.reload()
      await disabledRow.click()
      await expect(page).toHaveURL(saved.dashboardUrl)
      await expect(enabledSwitch).toHaveAttribute('aria-checked', 'false')

      const enabledResult = await callSkillTool(mcp, setStatus, { ...target, enabled: true })
      expect(skillSetStatusOutputSchema.parse(enabledResult)).toEqual({ ...saved, revision: 3 })
      await page.reload()
      await expect(enabledSwitch).toBeChecked()
      await expect(enabledRow).toBeVisible()
      await filter.getByRole('link', { name: 'Enabled', exact: true }).click()
      const rowAction = tree.getByRole('button', { name: `Actions for ${saved.name}` })
      await rowAction.click()
      await page.getByRole('menuitem', { name: 'Disable', exact: true }).click()
      await expect(enabledRow).toHaveCount(0)

      const replacementResult = await callSkillTool(mcp, create, { files: skillFiles })
      const replacement = skillCreateOutputSchema.parse(replacementResult)
      expect(replacement).toMatchObject({ name: saved.name, revision: 1, enabled: true })
      expect(replacement.skillId).not.toBe(saved.skillId)
      const disabledResult = await callSkillTool(mcp, create, { files: skillFiles, enabled: false })
      const disabled = skillCreateOutputSchema.parse(disabledResult)
      expect(disabled).toMatchObject({ name: saved.name, revision: 1, enabled: false })

      const firstResult = await callSkillTool(mcp, list, { status: 'disabled', limit: 1 })
      const first = skillListOutputSchema.parse(firstResult)
      expect(first).toMatchObject({
        status: 'disabled',
        complete: false,
        nextCursor: expect.any(String),
      })
      await expect(
        callSkillTool(mcp, list, { limit: 1, cursor: first.nextCursor }),
      ).rejects.toMatchObject(mcpError('SKILL_CATALOG_CHANGED'))
      const lastResult = await callSkillTool(mcp, list, {
        status: 'disabled',
        limit: 1,
        cursor: first.nextCursor,
      })
      const last = skillListOutputSchema.parse(lastResult)
      const originalDisabled = { ...disabledSummary, revision: 4 }
      expect(last).toMatchObject({ status: 'disabled', complete: true })
      expect([...first.entries, ...last.entries]).toEqual(
        expect.arrayContaining([originalDisabled, disabled]),
      )
      const current = { ...target, revision: 4 }
      await expect(
        callSkillTool(mcp, setStatus, { ...current, enabled: true }),
      ).rejects.toMatchObject({
        ...mcpError('SKILL_NAME_CONFLICT'),
        message: expect.stringContaining('already uses this name'),
      })
      await page.goto(saved.dashboardUrl)
      await expect(enabledSwitch).toHaveAttribute('aria-checked', 'false')
      await enabledSwitch.click()
      await expect(page.getByRole('alert')).toContainText('already uses this name')
      await expect(enabledSwitch).toHaveAttribute('aria-checked', 'false')
      await page.goto(disabled.dashboardUrl)
      await expect(enabledSwitch).toHaveAttribute('aria-checked', 'false')
      const pinnedDisabled = { ...current, status: 'disabled' }
      expect(await callSkillTool(mcp, get, pinnedDisabled)).toMatchObject({
        ...originalDisabled,
        files: skillFiles,
      })

      await openSkillsAccess(page, url, clientName)
      await changeSkillsAccess(page, 'Read')
      expect((await discoverSkillTools(mcp)).map(({ toolName }) => toolName).sort()).toEqual([
        'skills.get',
        'skills.list',
      ])
      await assertToolDenied(mcp, setStatus)
      await expect(callSkillTool(mcp, get, pinnedDisabled)).rejects.toMatchObject(
        mcpError('TOOL_UNAVAILABLE'),
      )
      await expect(callSkillTool(mcp, list, { status: 'disabled' })).rejects.toMatchObject(
        mcpError('TOOL_UNAVAILABLE'),
      )
      expect(await callSkillTool(mcp, list)).toMatchObject({
        status: 'enabled',
        entries: [replacement],
      })
      await changeSkillsAccess(page, 'No access')
      await assertToolDenied(mcp, list)
      await changeSkillsAccess(page, 'Write')
      expect(await callSkillTool(mcp, get, pinnedDisabled)).toMatchObject(originalDisabled)

      await page.goto(`${url}/skills`)
      await rowAction.click()
      await page.getByRole('menuitem', { name: 'Disable', exact: true }).click()
      await expect(enabledRow).toHaveCount(0)
      await page.goto(saved.dashboardUrl)
      const originalLink = page.locator(`a[href="/skills/${saved.skillId}"]`)
      const originalRow = tree.getByRole('listitem').filter({ has: originalLink })
      await originalRow.getByRole('button', { name: `Actions for ${saved.name}` }).click()
      await page.getByRole('menuitem', { name: 'Enable', exact: true }).click()
      await expect(enabledSwitch).toBeChecked()
      expect(await callSkillTool(mcp, get, { ...current, revision: 5 })).toMatchObject({
        ...saved,
        revision: 5,
        files: skillFiles,
      })
    } finally {
      await mcp.close()
    }
  } finally {
    await client.close()
    await app.close()
  }
})

test('PostgreSQL Skills retain disabled revisions through restart and stopped snapshot recovery', async ({
  page,
  browser,
  installation,
}) => {
  test.setTimeout(90_000)
  const { url, directory } = installation
  const app = await personalInstallation(installation)
  const client = await personalClient(url, clientName)
  const target = await createPostgresDatabase()
  const resource = `${url}/mcp`
  try {
    await app.claim(page)
    const tokens = await delegate(page, client, resource)
    const mcp = await connectMcp(resource, tokens.access_token)
    let disabled: typeof skillGetOutputSchema._output
    try {
      await openSkillsAccess(page, url, clientName)
      await changeSkillsAccess(page, 'Write')
      const create = await describeSkillTool(mcp, 'skills.create')
      const get = await describeSkillTool(mcp, 'skills.get')
      const created = await callSkillTool(mcp, create, { files: skillFiles })
      const saved = skillCreateOutputSchema.parse(created)
      const setStatus = await findTool(mcp, builtInPatchbayConnection.id, 'skills.set_status')
      const pinned = { skillId: saved.skillId, revision: 2, status: 'disabled' }
      await callSkillTool(mcp, setStatus, { skillId: saved.skillId, revision: 1, enabled: false })
      const result = await callSkillTool(mcp, get, pinned)
      disabled = skillGetOutputSchema.parse(result)

      await app.restart()
      expect(await callSkillTool(mcp, get, pinned)).toEqual(disabled)
      await page.goto(saved.dashboardUrl)
      await expect(page.getByRole('switch', { name: 'Enabled' })).toHaveAttribute(
        'aria-checked',
        'false',
      )
    } finally {
      await mcp.close()
    }

    const archive = join(directory, 'skills-status.pby')
    const storage = postgresTestStorage(target.url)
    await app.stop()
    const exported = await installation
      .launch(
        ['backup', 'export', '--output', archive, '--backup-secret-stdin'],
        false,
        restoreBackupSecret,
      )
      .result()
    expect(exported.code, exported.stderr).toBe(0)
    const restored = await installation
      .launch(
        [
          'backup',
          'restore',
          '--input',
          archive,
          '--data-dir',
          join(directory, 'restored'),
          '--origin',
          url,
          '--backup-secret-stdin',
          '--yes',
        ],
        false,
        restoreBackupSecret,
        storage,
      )
      .result()
    expect(restored.code, restored.stderr).toBe(0)

    const setupFile = join(directory, 'restored-setup-code')
    const setup = await installation
      .launch(['operator', 'setup', '--output', setupFile], false, undefined, storage)
      .result()
    expect(setup.code, setup.stderr).toBe(0)
    await app.start(undefined, storage).ready()
    const stale = await fetch(resource, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    })
    expect(stale.status).toBe(401)
    expect((await client.refresh(tokens.refresh_token, resource)).ok).toBe(false)

    const freshPage = await browser.newPage()
    const freshClient = await personalClient(url, 'Recovered Skills Client')
    try {
      await app.claim(freshPage, setupFile)
      await freshPage.goto(disabled.dashboardUrl)
      await expect(freshPage.getByRole('switch', { name: 'Enabled' })).toHaveAttribute(
        'aria-checked',
        'false',
      )
      const viewer = freshPage.getByRole('region', { name: 'Read-only file viewer' })
      expect(await viewer.locator('code').textContent()).toBe(skillFiles[0]?.content)
      const freshTokens = await delegate(freshPage, freshClient, resource)
      const freshMcp = await connectMcp(resource, freshTokens.access_token)
      try {
        const access = await openSkillsAccess(freshPage, url, 'Recovered Skills Client')
        await expect(access).toContainText('No access')
        expect(await discoverSkillTools(freshMcp)).toEqual([])
        await changeSkillsAccess(freshPage, 'Write')
        const list = await describeSkillTool(freshMcp, 'skills.list')
        const get = await describeSkillTool(freshMcp, 'skills.get')
        const pinned = { skillId: disabled.skillId, revision: disabled.revision }
        expect(await callSkillTool(freshMcp, list)).toMatchObject({ entries: [], complete: true })
        await expect(callSkillTool(freshMcp, get, pinned)).rejects.toMatchObject(
          mcpError('TOOL_UNAVAILABLE'),
        )
        expect(await callSkillTool(freshMcp, get, { ...pinned, status: 'disabled' })).toEqual({
          ...disabled,
          scopeId: expect.any(String),
        })
      } finally {
        await freshMcp.close()
      }
    } finally {
      await freshClient.close()
      await freshPage.close()
    }
  } finally {
    await app.stop()
    await target.dispose()
    await client.close()
    await app.close()
  }
})
