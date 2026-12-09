import { join } from 'node:path'
import {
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
  await using cleanup = new AsyncDisposableStack()
  const app = await personalInstallation(installation)
  cleanup.defer(app.close)
  const client = await personalClient(url, clientName)
  cleanup.defer(client.close)
  const resource = `${url}/mcp`
  await app.claim(page)
  const tokens = await delegate(page, client, resource)
  const mcp = await connectMcp(resource, tokens.access_token)
  cleanup.defer(() => mcp.close())

  await openSkillsAccess(page, url, clientName)
  await changeSkillsAccess(page, 'Write')
  const create = await describeSkillTool(mcp, 'skills.create')
  const list = await describeSkillTool(mcp, 'skills.list')
  const get = await describeSkillTool(mcp, 'skills.get')
  const setStatus = await describeSkillTool(mcp, 'skills.set_status', 'mutating')
  const created = await callSkillTool(mcp, create, { files: skillFiles })
  const saved = skillCreateOutputSchema.parse(created)
  expect(saved).toMatchObject({ enabled: true, revision: 1 })

  const tree = page.getByRole('navigation', { name: 'Skill library' })
  const enabledSwitch = page.getByRole('switch', { name: 'Enabled or Disabled' })
  const enabledRow = tree.getByRole('link', { name: saved.name, exact: true })
  const disabledRow = tree.getByRole('link', { name: `${saved.name} Disabled`, exact: true })
  await page.goto(saved.dashboardUrl)
  await expect(enabledSwitch).toBeChecked()
  await page
    .locator('label')
    .filter({ hasText: /^Enabled$/ })
    .click()
  await expect(page.locator('label').filter({ hasText: /^Disabled$/ })).toBeVisible()
  await expect(enabledSwitch).toHaveAttribute('aria-checked', 'false')
  const target = { skillId: saved.skillId, revision: 2 }
  const disabledRead = { ...target, status: 'disabled' }
  const disabledSummary = { ...saved, revision: 2, enabled: false }
  const deliveryRead = callSkillTool(mcp, get, target)
  await expect(deliveryRead).rejects.toMatchObject(mcpError('TOOL_UNAVAILABLE'))
  const disabledBundle = await callSkillTool(mcp, get, disabledRead)
  expect(disabledBundle).toMatchObject({
    ...disabledSummary,
    files: skillFiles,
  })
  const enabledCatalog = await callSkillTool(mcp, list)
  expect(enabledCatalog).toMatchObject({
    status: 'enabled',
    entries: [],
    complete: true,
  })
  const disabledCatalog = await callSkillTool(mcp, list, { status: 'disabled' })
  expect(disabledCatalog).toMatchObject({
    status: 'disabled',
    entries: [disabledSummary],
    complete: true,
  })
  const staleRead = callSkillTool(mcp, get, { ...disabledRead, revision: 1 })
  await expect(staleRead).rejects.toMatchObject(mcpError('SKILL_REVISION_CHANGED'))
  const staleWrite = callSkillTool(mcp, setStatus, { ...target, revision: 1, enabled: false })
  await expect(staleWrite).rejects.toMatchObject(mcpError('SKILL_REVISION_CHANGED'))
  const unchanged = await callSkillTool(mcp, setStatus, { ...target, enabled: false })
  expect(unchanged).toEqual(disabledSummary)

  await page.goto(`${url}/skills`)
  await expect(tree.getByRole('navigation', { name: 'Skill status' })).toHaveCount(0)
  await expect(disabledRow).toBeVisible()
  await page.reload()
  await disabledRow.click()
  await expect(page).toHaveURL(saved.dashboardUrl)
  await expect(enabledSwitch).toHaveAttribute('aria-checked', 'false')

  const enabledResult = await callSkillTool(mcp, setStatus, { ...target, enabled: true })
  const reenabled = skillSetStatusOutputSchema.parse(enabledResult)
  expect(reenabled).toEqual({ ...saved, revision: 3 })
  await page.reload()
  await expect(enabledSwitch).toBeChecked()
  await expect(enabledRow).toBeVisible()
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
  const wrongStatusPage = callSkillTool(mcp, list, { limit: 1, cursor: first.nextCursor })
  await expect(wrongStatusPage).rejects.toMatchObject(mcpError('SKILL_CATALOG_CHANGED'))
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
  const conflictingEnable = callSkillTool(mcp, setStatus, { ...current, enabled: true })
  await expect(conflictingEnable).rejects.toMatchObject({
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
  const preservedBundle = await callSkillTool(mcp, get, pinnedDisabled)
  expect(preservedBundle).toMatchObject({
    ...originalDisabled,
    files: skillFiles,
  })
  await expect(
    callSkillTool(mcp, get, { ...pinnedDisabled, format: 'install-v1' }),
  ).rejects.toMatchObject(mcpError('INPUT_INVALID'))

  await openSkillsAccess(page, url, clientName)
  await changeSkillsAccess(page, 'Read')
  const readTools = await discoverSkillTools(mcp)
  expect(readTools.map(({ toolName }) => toolName).sort()).toEqual([
    'skills.get',
    'skills.list',
    'skills.sync',
  ])
  await assertToolDenied(mcp, setStatus)
  const disabledReadAsReadClient = callSkillTool(mcp, get, pinnedDisabled)
  await expect(disabledReadAsReadClient).rejects.toMatchObject(mcpError('TOOL_UNAVAILABLE'))
  const disabledListAsReadClient = callSkillTool(mcp, list, { status: 'disabled' })
  await expect(disabledListAsReadClient).rejects.toMatchObject(mcpError('TOOL_UNAVAILABLE'))
  const replacementCatalog = await callSkillTool(mcp, list)
  expect(replacementCatalog).toMatchObject({
    status: 'enabled',
    entries: [replacement],
  })
  await changeSkillsAccess(page, 'No access')
  await assertToolDenied(mcp, list)
  await changeSkillsAccess(page, 'Write')
  const regainedBundle = await callSkillTool(mcp, get, pinnedDisabled)
  expect(regainedBundle).toMatchObject(originalDisabled)

  await page.goto(`${url}/skills`)
  await expect(enabledRow).toBeVisible()
  await expect(disabledRow).toHaveCount(2)
  const replacementLink = page.locator(`a[href="/skills/${replacement.skillId}"]`)
  const replacementRow = tree.getByRole('listitem').filter({ has: replacementLink })
  await replacementRow.getByRole('button', { name: `Actions for ${saved.name}` }).click()
  await page.getByRole('menuitem', { name: 'Disable', exact: true }).click()
  await expect(enabledRow).toHaveCount(0)
  await page.goto(saved.dashboardUrl)
  const originalLink = page.locator(`a[href="/skills/${saved.skillId}"]`)
  const originalRow = tree.getByRole('listitem').filter({ has: originalLink })
  await originalRow.getByRole('button', { name: `Actions for ${saved.name}` }).click()
  await page.getByRole('menuitem', { name: 'Enable', exact: true }).click()
  await expect(enabledSwitch).toBeChecked()
  const enabledBundle = await callSkillTool(mcp, get, { ...current, revision: 5 })
  expect(enabledBundle).toMatchObject({
    ...saved,
    revision: 5,
    files: skillFiles,
  })
})

test('PostgreSQL Skills retain disabled revisions through restart and stopped snapshot recovery', async ({
  page,
  browser,
  installation,
}) => {
  test.setTimeout(90_000)
  const { url, directory } = installation
  await using cleanup = new AsyncDisposableStack()
  const target = await createPostgresDatabase()
  cleanup.defer(target.dispose)
  const app = await personalInstallation(installation)
  cleanup.defer(app.close)
  const client = await personalClient(url, clientName)
  cleanup.defer(client.close)
  const resource = `${url}/mcp`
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
    const setStatus = await describeSkillTool(mcp, 'skills.set_status', 'mutating')
    const pinned = { skillId: saved.skillId, revision: 2, status: 'disabled' }
    await callSkillTool(mcp, setStatus, { skillId: saved.skillId, revision: 1, enabled: false })
    const result = await callSkillTool(mcp, get, pinned)
    disabled = skillGetOutputSchema.parse(result)

    await app.restart()
    const restartedBundle = await callSkillTool(mcp, get, pinned)
    expect(restartedBundle).toEqual(disabled)
    await page.goto(saved.dashboardUrl)
    await expect(page.getByRole('switch', { name: 'Enabled or Disabled' })).toHaveAttribute(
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
  const staleRefresh = await client.refresh(tokens.refresh_token, resource)
  expect(staleRefresh.ok).toBe(false)

  const freshPage = await browser.newPage()
  cleanup.defer(() => freshPage.close())
  const freshClient = await personalClient(url, 'Recovered Skills Client')
  cleanup.defer(freshClient.close)

  await app.claim(freshPage, setupFile)
  await freshPage.goto(disabled.dashboardUrl)
  await expect(freshPage.getByRole('switch', { name: 'Enabled or Disabled' })).toHaveAttribute(
    'aria-checked',
    'false',
  )
  const viewer = freshPage.getByRole('region', { name: 'Read-only file viewer' })
  const restoredSource = await viewer.locator('code').textContent()
  expect(restoredSource).toBe(skillFiles[0]?.content)
  const freshTokens = await delegate(freshPage, freshClient, resource)
  const freshMcp = await connectMcp(resource, freshTokens.access_token)
  cleanup.defer(() => freshMcp.close())

  const access = await openSkillsAccess(freshPage, url, 'Recovered Skills Client')
  await expect(access).toContainText('No access')
  const freshTools = await discoverSkillTools(freshMcp)
  expect(freshTools).toEqual([])
  await changeSkillsAccess(freshPage, 'Write')
  const list = await describeSkillTool(freshMcp, 'skills.list')
  const get = await describeSkillTool(freshMcp, 'skills.get')
  const pinned = { skillId: disabled.skillId, revision: disabled.revision }
  const restoredCatalog = await callSkillTool(freshMcp, list)
  expect(restoredCatalog).toMatchObject({ entries: [], complete: true })
  const restoredDeliveryRead = callSkillTool(freshMcp, get, pinned)
  await expect(restoredDeliveryRead).rejects.toMatchObject(mcpError('TOOL_UNAVAILABLE'))
  const restoredBundle = await callSkillTool(freshMcp, get, { ...pinned, status: 'disabled' })
  expect(restoredBundle).toEqual({
    ...disabled,
    scopeId: expect.any(String),
  })
})
