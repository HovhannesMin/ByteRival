import { expect, test } from '@playwright/test'

test('mobile installation guide, manifest and offline recovery avoid private caches', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium service-worker installation test')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/learning/features', route => route.fulfill({
    json: { pwa: true, analytics: false, quizAi: false, interview: false, code: false },
    headers: { 'Cache-Control': 'no-store' },
  }))
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Install ByteRival' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  const manifest = await (await page.request.get('/brand/manifest.webmanifest')).json()
  expect(manifest.display).toBe('standalone')
  expect(manifest.icons.some((icon: { purpose?: string }) => icon.purpose === 'maskable')).toBe(true)
  const paths = await page.evaluate(async () => {
    const matching = (await caches.keys()).filter(key => key.startsWith('byterival-shell-'))
    return (await Promise.all(matching.map(async key => (await (await caches.open(key)).keys())
      .map(request => new URL(request.url).pathname)))).flat()
  })
  expect(paths).toContain('/offline.html')
  expect(paths.every(path => !path.startsWith('/api') && !path.startsWith('/media') && !path.startsWith('/socket.io'))).toBe(true)
  await context.setOffline(true)
  await page.goto('/student/results')
  await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible()
  await context.setOffline(false)
  await page.getByRole('link', { name: 'Try again' }).click()
  await expect(page.getByRole('button', { name: 'Install ByteRival' })).toBeVisible()
})
