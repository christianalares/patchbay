import { skillCreateOutputSchema } from '@patchbay/contracts'
import { friend, operator } from './github-fixture.js'
import { expect } from './installation.js'
import {
  connectMcp,
  delegate,
  personalClient,
  personalInstallation,
} from './personal-mcp-fixture.js'
import { postgresTest as test } from './postgres-installation.js'
import {
  callSkillTool,
  changeSkillsAccess,
  describeSkillTool,
  discoverSkillTools,
  openSkillsAccess,
  skillFiles,
} from './skills-fixture.js'
import { signOutAccount } from './workspace-navigation.js'

test('PostgreSQL Skills confirm deletion of enabled and disabled bundles', async ({
  page,
  installation,
}) => {
  test.setTimeout(90_000)
  const { url } = installation
  const clientName = 'Skill Delete Client'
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

  const tools = await discoverSkillTools(mcp)
  expect(tools.map(({ toolName }) => toolName).sort()).toEqual([
    'skills.create',
    'skills.get',
    'skills.list',
    'skills.set_status',
    'skills.sync',
    'skills.update',
  ])
  const create = await describeSkillTool(mcp, 'skills.create')
  const get = await describeSkillTool(mcp, 'skills.get')
  const list = await describeSkillTool(mcp, 'skills.list')
  const created = await callSkillTool(mcp, create, { files: skillFiles, enabled: false })
  const selected = skillCreateOutputSchema.parse(created)
  const duplicateResult = await callSkillTool(mcp, create, { files: skillFiles, enabled: false })
  const duplicate = skillCreateOutputSchema.parse(duplicateResult)
  const selectedTarget = { skillId: selected.skillId, revision: selected.revision }
  const duplicateTarget = { skillId: duplicate.skillId, revision: duplicate.revision }
  const status = 'disabled'

  const tree = page.getByRole('navigation', { name: 'Skill library' })
  const viewer = page.getByRole('region', { name: 'Read-only file viewer' })
  const headerActions = page.getByRole('button', { name: 'Skill actions', exact: true })
  const deleteItem = page.getByRole('menuitem', { name: 'Delete', exact: true })
  const dialog = page.getByRole('alertdialog', { name: `Delete ${selected.name}?` })
  const cancel = dialog.getByRole('button', { name: 'Cancel' })
  const confirm = dialog.getByRole('button', { name: 'Delete skill' })
  const missingSkill = { code: -32602, data: { code: 'TOOL_UNAVAILABLE' } }
  const prefix = page.getByLabel('Prefix', { exact: true })
  const statusSwitch = page.getByRole('switch', { name: 'Enabled or Disabled' })

  async function openDelete(actions = headerActions) {
    await expect(actions).toBeVisible()
    await actions.click()
    await expect(deleteItem).toBeVisible()
    await deleteItem.click()
    await expect(confirm).toBeEnabled()
  }

  await page.goto(selected.dashboardUrl)
  const supportingFile = tree.getByRole('button', { name: 'openai.yaml' })
  await supportingFile.click()
  await openDelete()
  await expect(dialog).toHaveAccessibleDescription(
    `This permanently deletes the disabled ${selected.name} skill bundle and all its files from your Personal Workspace.`,
  )
  await expect(cancel).toBeFocused()
  await cancel.click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(selected.dashboardUrl)
  await expect(supportingFile).toHaveAttribute('aria-current', 'true')
  await expect(viewer.getByRole('heading', { name: 'openai.yaml' })).toBeVisible()
  const afterCancel = await callSkillTool(mcp, get, { ...selectedTarget, status })
  expect(afterCancel).toMatchObject({ ...selected, files: skillFiles })

  const duplicateLink = page.locator(`a[href="/skills/${duplicate.skillId}"]`)
  const duplicateRow = tree.getByRole('listitem').filter({ has: duplicateLink })
  await openDelete(duplicateRow.getByRole('button', { name: `Actions for ${duplicate.name}` }))
  await expect(cancel).toBeFocused()
  await confirm.click()
  await expect(dialog).toBeHidden()
  await expect(duplicateLink).toHaveCount(0)
  await expect(page).toHaveURL(selected.dashboardUrl)
  await expect(supportingFile).toHaveAttribute('aria-current', 'true')
  await expect(callSkillTool(mcp, get, { ...duplicateTarget, status })).rejects.toMatchObject(
    missingSkill,
  )
  const afterDuplicateDelete = await callSkillTool(mcp, get, { ...selectedTarget, status })
  expect(afterDuplicateDelete).toEqual(afterCancel)

  const currentTarget =
    await test.step('status changes invalidate an open confirmation', async () => {
      const setStatus = await describeSkillTool(mcp, 'skills.set_status', 'mutating')
      const conflict = dialog.getByRole('alert')
      await prefix.fill('unsaved-prefix')
      await openDelete()
      await callSkillTool(mcp, setStatus, { ...selectedTarget, enabled: true })
      const libraryRead = (address: URL) => {
        return (
          address.pathname.startsWith('/_serverFn/') &&
          decodeURIComponent(address.search).includes(selected.skillId)
        )
      }
      await page.route(libraryRead, (route) => route.abort('failed'))
      await confirm.click()
      await expect(conflict).toContainText('The skill changed.')
      await expect(dialog).toBeVisible()
      await page.unroute(libraryRead)
      await cancel.click()
      await expect(prefix).toHaveValue('unsaved-prefix')
      await expect(viewer.getByRole('heading', { name: 'openai.yaml' })).toBeVisible()
      await expect(page.getByRole('alert')).toContainText('Skills could not be refreshed')

      const enabledTarget = { ...selectedTarget, revision: 2 }
      const enabledBundle = await callSkillTool(mcp, get, enabledTarget)
      expect(enabledBundle).toMatchObject({ ...enabledTarget, enabled: true, files: skillFiles })
      await page.getByRole('button', { name: 'Retry' }).click()
      await expect(statusSwitch).toBeChecked()
      await expect(prefix).toHaveValue('unsaved-prefix')
      await expect(headerActions).toBeVisible()
      await tree.getByRole('button', { name: `Actions for ${selected.name}` }).click()
      await expect(page.getByRole('menuitem', { name: 'Disable', exact: true })).toBeVisible()
      await expect(deleteItem).toBeVisible()
      await page.keyboard.press('Escape')

      await statusSwitch.click()
      await expect(statusSwitch).not.toBeChecked()
      await openDelete()
      await callSkillTool(mcp, setStatus, { ...selectedTarget, revision: 3, enabled: true })
      await callSkillTool(mcp, setStatus, { ...selectedTarget, revision: 4, enabled: false })
      await confirm.click()
      await expect(conflict).toContainText('The skill changed.')
      const disabledTarget = { ...selectedTarget, revision: 5 }
      const disabledBundle = await callSkillTool(mcp, get, { ...disabledTarget, status })
      expect(disabledBundle).toMatchObject({ ...disabledTarget, enabled: false, files: skillFiles })
      await cancel.click()
      await expect(dialog).toBeHidden()
      return disabledTarget
    })

  await test.step('a different signed-in User cannot confirm the open dialog', async () => {
    await openDelete()
    const accountTab = await page.context().newPage()
    try {
      await accountTab.goto(`${url}/skills`)
      await signOutAccount(accountTab)
      await expect(accountTab).toHaveURL(`${url}/login`)
      app.github.select(friend)
      await accountTab.getByRole('button', { name: /^(Sign in|Continue) with GitHub$/ }).click()
      await expect(
        accountTab.getByRole('button', { name: `Account menu for ${friend.login}` }),
      ).toBeVisible()

      await expect(confirm).toBeVisible()
      await confirm.click()
      await expect(page).toHaveURL(`${url}/login`)
      const afterAccountChange = await callSkillTool(mcp, get, { ...currentTarget, status })
      expect(afterAccountChange).toMatchObject({
        ...currentTarget,
        enabled: false,
        files: skillFiles,
      })
      await signOutAccount(accountTab)
      await expect(accountTab).toHaveURL(`${url}/login`)
    } finally {
      await accountTab.close()
    }

    app.github.select(operator)
    await page.getByRole('button', { name: /^(Sign in|Continue) with GitHub$/ }).click()
    await expect(page).toHaveURL(`${url}/connections`)
    await page.goto(selected.dashboardUrl)
  })

  await statusSwitch.click()
  await expect(statusSwitch).toBeChecked()
  const enabledTarget = { ...currentTarget, revision: currentTarget.revision + 1 }
  const enabledBundle = await callSkillTool(mcp, get, enabledTarget)
  expect(enabledBundle).toMatchObject({ ...enabledTarget, enabled: true, files: skillFiles })
  await openDelete()
  await expect(dialog).toHaveAccessibleDescription(
    `This permanently deletes the enabled ${selected.name} skill bundle and all its files from your Personal Workspace.`,
  )
  await confirm.click()
  await expect(page).toHaveURL(`${url}/skills`)
  await expect(page.getByText('No skills yet.', { exact: false })).toBeVisible()
  const remaining = await callSkillTool(mcp, list, { status })
  expect(remaining).toMatchObject({ status, entries: [], complete: true })
  const enabledCatalog = await callSkillTool(mcp, list)
  expect(enabledCatalog).toMatchObject({ status: 'enabled', entries: [], complete: true })
  await expect(callSkillTool(mcp, get, enabledTarget)).rejects.toMatchObject(missingSkill)
  await page.goto(selected.dashboardUrl)
  await expect(page.getByRole('alert')).toContainText('Skill not found in your Personal Workspace.')
})
