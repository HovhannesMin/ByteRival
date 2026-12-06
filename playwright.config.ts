import { defineConfig } from '@playwright/test'

const webPort = process.env.QA_E2E_WEB_PORT || '54173'
const apiPort = process.env.QA_E2E_API_PORT || '54171'
const origin = 'http://localhost:' + webPort

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  timeout: process.env.QA_TEST_POSTGRES === '1' ? 480_000 : 90_000,
  expect: { timeout: process.env.QA_TEST_POSTGRES === '1' ? 20_000 : 5_000 },
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: origin,
    browserName: process.env.QA_E2E_ENGINE === 'webkit' ? 'webkit' : process.env.QA_E2E_ENGINE === 'firefox' ? 'firefox' : 'chromium',
    channel: process.env.QA_E2E_ENGINE ? undefined : process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    viewport: { width: 1440, height: 950 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `PORT=${apiPort} WEB_PORT=${webPort} npm exec -- vite --host 0.0.0.0`,
    url: origin,
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
