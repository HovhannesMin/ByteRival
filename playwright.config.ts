import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  timeout: process.env.QA_TEST_POSTGRES === '1' ? 480_000 : 90_000,
  expect: { timeout: process.env.QA_TEST_POSTGRES === '1' ? 20_000 : 5_000 },
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:54173',
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    viewport: { width: 1440, height: 950 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'PORT=54171 WEB_PORT=54173 npm exec -- vite --host 0.0.0.0',
    url: 'http://localhost:54173',
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
