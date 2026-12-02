import { consumerInstallation } from './consumer-installation.js'
import { expect, test } from './installation.js'

test('theme follows the system, keeps an explicit choice across routes and reloads, and renders bundled logos', async ({
  installation,
  page,
}, testInfo) => {
  const app = await consumerInstallation(installation)
  try {
    await page.context().addCookies(
      app.cookie.split('; ').map((pair) => {
        const at = pair.indexOf('=')

        return {
          name: pair.slice(0, at),
          value: pair.slice(at + 1),
          url: installation.url,
        }
      }),
    )
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto(`${installation.url}/connections`)
    const root = page.locator('html')
    const theme = page.getByRole('combobox', { name: 'Color theme' })
    await expect(theme).toContainText('System')
    await expect(theme).toHaveCSS('cursor', 'pointer')
    await expect(root).not.toHaveClass(/dark/)
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(root).toHaveClass(/dark/)
    await theme.click()
    const light = page.getByRole('option', { name: 'Light', exact: true })
    await expect(light).toHaveCSS('cursor', 'pointer')
    await light.click()
    await expect(root).not.toHaveClass(/dark/)
    await page.getByRole('link', { name: 'Add Connection', exact: true }).click()
    await expect(theme).toContainText('Light')
    const logoRequests: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('svgl.app')) {
        logoRequests.push(request.url())
      }
    })
    await page.reload()
    for (const name of [
      'Gmail',
      'Calendar',
      'Notion',
      'GitHub',
      'Supabase',
      'Neon',
      'Railway',
      'Cloudflare',
      'Trigger.dev',
      'Vercel',
    ]) {
      const logo = page.getByRole('link', { name, exact: true }).locator('img')
      await expect(logo).toBeVisible()
      expect(
        await logo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
      ).toBe(true)
      const source = (await logo.getAttribute('src')) ?? ''
      expect(
        source.startsWith('data:image/svg+xml') ||
          new URL(source, installation.url).origin === installation.url,
      ).toBe(true)
    }
    expect(logoRequests).toEqual([])
    const categories = page.getByRole('group', { name: 'App categories' })
    for (const name of ['All apps', 'Communication', 'Developer tools', 'Productivity']) {
      await expect(categories.getByRole('button', { name, exact: true })).toHaveCSS(
        'cursor',
        'pointer',
      )
    }
    await page.getByLabel('Search apps', { exact: true }).fill('GitHub')
    await expect(page.getByRole('link', { name: 'GitHub', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Gmail', exact: true })).toHaveCount(0)
    await page.getByLabel('Search apps', { exact: true }).fill('Trigger')
    await expect(
      page.getByRole('article', {
        name: 'Trigger.dev availability',
        exact: true,
      }),
    ).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Trigger.dev', exact: true })).toContainText(
      'API tools',
    )
    await page.getByLabel('Search apps', { exact: true }).fill('')
    await page.screenshot({
      path: testInfo.outputPath('apps-light.png'),
      fullPage: true,
      animations: 'disabled',
    })
    await theme.click()
    await page.getByRole('option', { name: 'Dark', exact: true }).click()
    await expect(root).toHaveClass(/dark/)
    await expect(page.getByRole('listbox')).toBeHidden()
    await page.screenshot({
      path: testInfo.outputPath('apps-dark.png'),
      fullPage: true,
      animations: 'disabled',
    })
    await page.reload()
    await expect(theme).toContainText('Dark')
    await expect(root).toHaveClass(/dark/)
    await page.emulateMedia({ colorScheme: 'light' })
    await expect(root).toHaveClass(/dark/)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({
      path: testInfo.outputPath('apps-dark-mobile.png'),
      fullPage: true,
      animations: 'disabled',
    })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
    await page.getByRole('button', { name: 'Toggle Sidebar', exact: true }).click()
    for (const name of ['Connections', 'Access Groups', 'Activity', 'Settings']) {
      await expect(
        page
          .getByRole('navigation', { name: 'Main navigation' })
          .getByRole('link', { name, exact: true }),
      ).toBeInViewport()
    }
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(page).toHaveURL(/\/login/)
    await expect(page.locator('label').filter({ hasText: /^Email$/ })).toHaveCSS(
      'cursor',
      'pointer',
    )
    await expect(theme).toContainText('Dark')
    await expect(root).toHaveClass(/dark/)
  } finally {
    await app.server.stop()
  }
})

test('theme updates across tabs and returns to the system when the preference is cleared', async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation)
  const other = await page.context().newPage()
  try {
    await page.emulateMedia({ colorScheme: 'light' })
    await other.emulateMedia({ colorScheme: 'light' })
    await page.goto(`${installation.url}/login`)
    await other.goto(`${installation.url}/login`)
    await page.getByRole('combobox', { name: 'Color theme' }).click()
    await page.getByRole('option', { name: 'Dark', exact: true }).click()
    await expect(other.locator('html')).toHaveClass(/dark/)
    await expect(other.getByRole('combobox', { name: 'Color theme' })).toContainText('Dark')
    await page.evaluate(() => localStorage.removeItem('patchbay-theme'))
    await expect(other.getByRole('combobox', { name: 'Color theme' })).toContainText('System')
    await expect(other.locator('html')).not.toHaveClass(/dark/)
    await other.emulateMedia({ colorScheme: 'dark' })
    await expect(other.locator('html')).toHaveClass(/dark/)
  } finally {
    await other.close()
    await app.server.stop()
  }
})

test('saved appearance applies before hydration and still works when storage is blocked', async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation)
  try {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.addInitScript(() => localStorage.setItem('patchbay-theme', 'dark'))
    await page.route('**/assets/*.js', (route) => route.abort())
    await page.goto(`${installation.url}/login`, {
      waitUntil: 'domcontentloaded',
    })
    await expect(page.locator('html')).toHaveClass(/dark/)
    await page.unroute('**/assets/*.js')
    const blocked = await page.context().newPage()
    try {
      await blocked.emulateMedia({ colorScheme: 'dark' })
      await blocked.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw new Error('Storage unavailable')
          },
        })
      })
      await blocked.goto(`${installation.url}/login`)
      await expect(blocked.locator('html')).toHaveClass(/dark/)
      await blocked.getByRole('combobox', { name: 'Color theme' }).click()
      await blocked.getByRole('option', { name: 'Light', exact: true }).click()
      await expect(blocked.locator('html')).not.toHaveClass(/dark/)
    } finally {
      await blocked.close()
    }
  } finally {
    await app.server.stop()
  }
})
