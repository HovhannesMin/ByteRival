// Requires isolated preview accounts, a seeded library and the real loopback worker.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { learningPreview as users } from './learning-preview-fixture.ts'
import { createServer } from 'vite'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
assert(process.env.NODE_ENV === 'development' && process.env.BYTERIVAL_LEARNING_FIXTURE === '1')
const db = new URL(process.env.DATABASE_URL_UNPOOLED)
assert(
  !process.env.DATABASE_URL &&
    db.hostname === '127.0.0.1' &&
    db.pathname === '/quizarena_loadtest' &&
    /^qa_test_[a-z0-9]+$/.test(process.env.PG_SCHEMA),
)
assert(process.env.PORT === '54841' && process.env.WEB_PORT === '54843')
const out = process.env.BR_SCREENSHOTS || 'test-results/progress'
mkdirSync(out, { recursive: true })
const web = 'http://localhost:54843'
const server = await createServer({ server: { host: 'localhost' } })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome' })
const base = web + '/student/universe'
const api = web + '/api/learning/judge/student'
const slug = 'signal-desk-total-frames'
const login = async (ctx, email = users.student) => {
  const r = await ctx.request.post(web + '/api/student/login', {
    headers: { Origin: web },
    data: { email, password: users.password },
  })
  assert(r.ok(), 'login ' + r.status())
}
try {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1050 }, colorScheme: 'dark' })
  await login(ctx)
  const page = await ctx.newPage()
  page.setDefaultTimeout(12000)
  const snapshot = async (name, selector) => {
    await page.waitForTimeout(800)
    await page.locator(selector).screenshot({ path: join(out, name + '.png'), animations: 'disabled' })
  }
  const button = (name) => page.getByRole('button', { name, exact: true })
  const result = page.locator('.judge-result')
  const label = (name) => page.locator('.br-detail').getByRole('img', { name, exact: true })
  const text = page.locator('.bs-desk .cm-content')
  const set = async (source) => {
    await text.click()
    await text.press('ControlOrMeta+a')
    await page.keyboard.insertText(source)
  }
  const submit = async (verdict) => {
    await button('Submit Solution').click()
    await expect(result).toContainText(verdict, { timeout: 25000 })
  }
  const good = 'print(sum(map(int,input().split())))'
  if (!process.argv.includes('--persisted')) {
    const other = await ctx.newPage()
    await other.goto(base)
    await expect(other.locator('.bs-row').first().locator('.br-todo')).toBeVisible()
    await page.goto(base + '/' + slug)
    await expect(label('Not attempted')).toBeVisible()
    await set(good)
    await button('Run Code').click()
    await expect(result).toContainText('Executed', { timeout: 20000 })
    await expect(label('Not attempted')).toBeVisible()
    await set('print(0)')
    await submit('Wrong Answer')
    await expect(label('Attempted')).toBeVisible()
    await set(good)
    await submit('Accepted')
    await expect(label('Solved')).toBeVisible()
    await expect(page.locator('.br-first')).toBeVisible()
    await expect(other.locator('.bs-row').first().locator('.br-solved')).toBeVisible()
    await other.close()
    await submit('Accepted')
    await expect(page.locator('.br-job')).toHaveCount(3)
    await set('print(1)')
    await submit('Wrong Answer')
    await expect(page.locator('.br-job')).toHaveCount(4)
    await expect(label('Solved')).toBeVisible()
    await page.reload()
    await expect(label('Solved')).toBeVisible()
    assert((await ctx.request.post(web + '/api/student/logout', { headers: { Origin: web } })).ok())
    assert.equal((await ctx.request.get(api + '/progress')).status(), 401)
    await login(ctx)
    console.log(
      'PASS Run Code, wrong, accepted, live second tab, repeated acceptance, wrong, reload, logout',
    )
  }
  await page.goto(base + '/' + slug)
  await expect(label('Solved')).toBeVisible()
  await expect(page.locator('.br-job')).toHaveCount(4)
  await button('Last Accepted Solution').click()
  await expect(page.locator('.br-source pre')).toHaveText(good)
  await button('Restore in editor').click()
  await expect(text).toContainText(good)
  await snapshot('solution', '.br-study')
  const stats = await (await ctx.request.get(api + '/progress')).json()
  const first = stats.records.find((r) => r.slug === slug)
  assert.equal(first.attempts, 4)
  assert.equal(first.accepted, 2)
  const second = 'signal-desk-missing-frames-to-equalize'
  if (!stats.records.some((r) => r.slug === second)) {
    await page.goto(base + '/' + second)
    await set('print(-99999)')
    await submit('Wrong Answer')
    await expect(label('Attempted')).toBeVisible()
  }
  const peer = await browser.newContext()
  await login(peer, users.independent)
  assert.equal((await peer.request.get(api + '/' + first.last_solution)).status(), 404)
  assert.equal((await (await peer.request.get(api + '/progress')).json()).records.length, 0)
  await peer.close()
  await page.goto(base)
  const row = page.locator('.bs-row').first()
  await expect(row.locator('.br-solved')).toBeVisible()
  if (!process.argv.includes('--persisted')) await row.getByRole('button').click()
  await expect(row.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.br-complete')).toContainText('1 / 150')
  await expect(page.locator('.br-difficulty').first()).toContainText('1 / 60')
  await expect(page.locator('.br-progress dl')).toContainText('40%')
  await expect(page.locator('.bs-row').nth(1).locator('.br-attempted')).toBeVisible()
  await snapshot('progress', '.br-progress')
  await snapshot('arena', '.br-study')
  for (const filter of ['Solved', 'Attempted', 'Bookmarked', 'Todo', 'All Problems']) {
    await page.locator('.br-tabs button').filter({ hasText: filter }).first().click()
    await expect(page.locator('.bs-row')).toHaveCount(
      ['Solved', 'Attempted', 'Bookmarked'].includes(filter) ? 1 : 15,
    )
  }
  await page.getByLabel('Language', { exact: true }).last().selectOption('C++')
  await page.getByLabel('Topic', { exact: true }).selectOption('C fundamentals')
  await page.getByRole('button', { name: /^Easy/ }).click()
  await page.getByRole('searchbox').fill('Total frames')
  await expect(page.locator('.bs-row')).toHaveCount(1)
  await row.locator('a').click()
  await expect(page.getByLabel('Programming language')).toHaveValue('C++')
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: 'light',
  })
  await mobile.addInitScript(() => localStorage.setItem('qa.language', 'hy'))
  await login(mobile)
  const phone = await mobile.newPage()
  await phone.goto(base)
  await expect(phone.locator('.bs-row').first().locator('.br-solved')).toBeVisible()
  await expect(phone.locator('.br-progress')).toContainText('Իմ առաջընթացը')
  await expect(phone.locator('.bs-row').first().getByRole('button')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await phone.locator('.br-progress').scrollIntoViewIfNeeded()
  await phone.locator('.br-progress').evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await phone.waitForTimeout(850)
  await phone.screenshot({ path: join(out, 'mobile.png'), animations: 'disabled' })
  await phone.locator('.br-tabs').evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await phone.waitForTimeout(650)
  await phone.screenshot({ path: join(out, 'mobile-list.png'), animations: 'disabled' })
  const title = await phone.locator('.bs-row strong').first().boundingBox()
  assert(title.width > 145 && title.height < 120, 'mobile title width')
  await phone.locator('.bs-row a').first().click()
  await expect(phone.locator('.br-job')).toHaveCount(4)
  assert(
    await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'mobile problem detail',
  )
  console.log(
    'PASS personal stats, history, restore, access isolation, filters, language, separate device, bookmarks, Armenian mobile',
  )
} finally {
  await browser.close()
  await server.close()
}
