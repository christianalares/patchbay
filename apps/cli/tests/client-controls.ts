import type { Locator, Page } from '@playwright/test'

export async function openClientAction(
  page: Page,
  label: string,
  action: 'Delete' | 'Edit' | 'Revoke',
) {
  await page.getByRole('button', { name: `Actions for ${label}`, exact: true }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

export async function openClientEditor(page: Page, label: string) {
  await openClientAction(page, label, 'Edit')

  return page.getByRole('dialog', { name: 'Edit client' })
}

export async function openClientGrantAction(
  row: Locator,
  action: 'Edit grant' | 'Remove grant' | 'Remove unavailable selections' = 'Edit grant',
) {
  await row.getByRole('button', { name: /^Grant actions for / }).click()
  await row.page().getByRole('menuitem', { name: action, exact: true }).click()
}
