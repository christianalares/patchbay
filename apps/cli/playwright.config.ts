import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testIgnore: '**/development.spec.ts',
  workers: 2,
  fullyParallel: false,
  timeout: 30_000,
  use: { browserName: 'chromium', headless: true },
})
