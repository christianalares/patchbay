import type { Page } from '@playwright/test'
import { expect } from './installation.js'

export async function createBot(page: Page, name: string) {
  await page.getByRole('link', { name: 'Bots', exact: true }).click()
  await page.getByRole('button', { name: 'Create Bot', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Create Bot' })
  await dialog.getByLabel('Bot name').fill(name)
  await dialog.getByRole('button', { name: 'Create Bot', exact: true }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
}

export async function issueBotToken(page: Page, name: string) {
  const delivery = page.waitForResponse((response) => {
    const request = response.request()

    return (
      request.method() === 'POST' &&
      new URL(request.url()).pathname.startsWith('/_serverFn/') &&
      request.postData()?.includes(name) === true
    )
  })
  const dialog = await openBotTokenCreation(page)
  await dialog.getByLabel('Token name').fill(name)
  await dialog.getByRole('radio', { name: 'Never', exact: true }).check()
  await dialog.getByRole('button', { name: 'Create token', exact: true }).click()
  expect((await delivery).headers()['cache-control']).toContain('no-store')
  await expect(dialog).toHaveCount(0)

  return revealBotToken(page)
}

async function revealBotToken(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Bot token', exact: true })
  const secret = dialog.getByRole('textbox', { name: 'Bot token', exact: true })
  await expect(secret).toHaveValue(/^pb_bot_[A-Za-z0-9_-]{43}$/)
  const token = await secret.inputValue()
  await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  return token
}

async function openBotTokenCreation(page: Page) {
  await page.getByRole('button', { name: 'Create token', exact: true }).click()

  return page.getByRole('dialog', { name: 'Create token', exact: true })
}

export async function setBotGrant(page: Page, botName: string) {
  const row = page
    .getByRole('table', { name: 'Bot Connection Grants' })
    .getByRole('row', { name: new RegExp(botName) })
  await row.getByRole('button', { name: 'Edit grant' }).click()
  await page.getByRole('radio', { name: 'All tools', exact: true }).check()
  await page.getByRole('button', { name: 'Save grant' }).click()
  await expect(row.getByText('All tools', { exact: true })).toBeVisible()
}
