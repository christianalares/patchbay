import type { Page } from '@playwright/test'
import { expect } from './installation.js'

export async function selectInvitationRole(page: Page, role: string) {
  const selector = page.getByRole('combobox', { name: 'Workspace role' })
  await selector.click()
  await page.getByRole('option', { name: role, exact: true }).click()
}

export async function readInvitationLink(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Invitation link' })
  const field = dialog.getByRole('textbox', { name: 'Invitation link' })
  await expect(field).toHaveValue(/\/invitations\/[0-9a-f-]{36}$/)
  const url = await field.inputValue()
  await dialog.getByRole('button', { name: 'Done' }).click()
  return url
}
