import { expect, type Page } from '@playwright/test'

export async function visitWorkspaceDirectory(page: Page) {
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Workspaces', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: 'Workspaces', exact: true })).toBeVisible()
}

export async function visitPersonalWorkspace(page: Page) {
  await visitWorkspaceDirectory(page)
  await page.getByRole('link', { name: 'Personal Workspace (Personal)', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Personal Workspace', exact: true })).toBeVisible()
}

export async function signOutAccount(page: Page) {
  await page.getByRole('button', { name: /Account menu for/ }).click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
}
