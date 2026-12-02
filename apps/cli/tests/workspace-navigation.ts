import { expect, type Page } from '@playwright/test'

export async function visitWorkspaceAppSetup(page: Page, workspaceUrl: string, appName: string) {
  const workspace = new URL(workspaceUrl)
  const catalog = new URL('/connections/new', workspace)
  catalog.searchParams.set('workspace', workspace.pathname.split('/').at(-1) ?? '')
  await page.goto(catalog.toString())
  const app = page.getByRole('link', { name: appName, exact: true })
  await expect(app).toBeVisible()
  await app.click()
}

export async function visitWorkspaceDirectory(page: Page) {
  const navigation = page.getByRole('navigation', { name: 'Main navigation' })
  const previousRelease = page.getByRole('navigation', { name: 'Workspace picker' })
  await expect(navigation.or(previousRelease).first()).toBeVisible()
  if (await previousRelease.isVisible()) {
    return
  }
  await navigation.getByRole('link', { name: 'Workspaces', exact: true }).click()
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
