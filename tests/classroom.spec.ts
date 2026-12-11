import { devices, expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { io, type Socket } from 'socket.io-client'
import { totpAt } from '../server/control-auth'
import { animatedFixture } from '../scripts/media-fixture'
import type { IntegrityReport } from '../shared/integrity'
import type { GuestCatalog, GuestState } from '../shared/guest'
import {
  scoreAnswer,
  type Dashboard,
  type GameState,
  type Leader,
  type Question,
  type SessionReport,
  type StudentProfile,
} from '../shared/model'

const webPort = process.env.QA_E2E_WEB_PORT || '54173'
const apiPort = process.env.QA_E2E_API_PORT || '54171'
const origin = 'http://localhost:' + webPort
const lanAddress = Object.values(networkInterfaces())
  .flat()
  .find((a) => a?.family === 'IPv4' && !a.internal)?.address
if (!lanAddress) throw new Error('The classroom regression requires a LAN interface.')
const lanOrigin = `http://${lanAddress}:${webPort}`
const headers = { Origin: origin }
const quizName = 'Browser verification quiz'
const questionText = 'What does a transaction guarantee?'
const correct = 'Atomic changes'
const dbRoot = join(process.cwd(), 'data', 'browser-')
let dir: string
let backend: ChildProcess | undefined
let lecturerPassword: string
const postgresTest = process.env.QA_TEST_POSTGRES === '1'
const controlKey = randomBytes(32).toString('hex')
const controlOwner = {email:'owner@control-fixture.invalid', password:'Fictional owner passphrase 42'}
let ownerCookie: Awaited<ReturnType<BrowserContext['cookies']>>[number] | undefined
let ownerSeed:Buffer
const testSchema = `qa_browser_${randomUUID().replaceAll('-', '')}`
function databaseEnv() {
  if (postgresTest && !process.env.DATABASE_URL_UNPOOLED && !process.env.DATABASE_URL) throw new Error('Set a PostgreSQL test URL.')
  return { DATABASE_BACKEND: postgresTest ? 'postgres' : 'sqlite', PG_SCHEMA: testSchema, DATABASE_PATH: join(dir, 'browser.sqlite') }
}

async function useHistoricalAnswerPolicy(game: string) {
  if (postgresTest) {
    const { default: pg } = await import('pg')
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL })
    await client.connect()
    try { await client.query(`UPDATE "${testSchema}".games SET retain_answers=1 WHERE id=$1`, [game]) }
    finally { await client.end() }
  } else {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(dir, 'browser.sqlite'))
    try { db.prepare('UPDATE games SET retain_answers=1 WHERE id=?').run(game) }
    finally { db.close() }
  }
}

async function emailField(email: string, kind: string, field: 'code' | 'link') {
  let value: string | undefined
  await expect.poll(() => {
    try {
      const entries = readFileSync(join(dir, 'emails.jsonl'), 'utf8').trim().split('\n')
        .filter(Boolean).map((line) => JSON.parse(line) as { email: string; kind?: string; code?: string; link?: string })
      value = entries.findLast((entry) => entry.email === email && entry.kind === kind)?.[field]
    } catch { value = undefined }
    return Boolean(value)
  }, { message: 'Expected an account message in the isolated outbox.' }).toBe(true)
  return value!
}
const emailLink = (email: string, kind: string) => emailField(email, kind, 'link')
const verificationCode = (email: string) => emailField(email, 'registration-code', 'code')
function emailToken(link: string) { return new URLSearchParams(new URL(link).hash.slice(1)).get('token')! }

async function startBackend(editable = false) {
  backend = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    env: {
      ...process.env,
      PORT: apiPort,
      WEB_PORT: webPort,
      ...databaseEnv(),
      NODE_ENV: 'test',
      QA_LEGACY_ANSWERS: editable ? '0' : '1',
      QA_EMAIL_OUTBOX: join(dir, 'emails.jsonl'),
      BYTERIVAL_INDEPENDENT_REGISTRATION:'1',
      BYTERIVAL_LECTURER_APPLICATIONS:'1',
      BYTERIVAL_CONTROL_KEY:controlKey,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('API startup timed out')), 30000)
    backend!.stdout!.on('data', (chunk) => {
      if (String(chunk).includes('byterival_ready')) {
        clearTimeout(timeout)
        resolve()
      }
    })
    backend!.once('exit', (code) => {
      clearTimeout(timeout)
      reject(new Error(`API exited with code ${code}`))
    })
    backend!.stderr!.on('data', (chunk) => process.stderr.write(chunk))
  })
}
async function stopBackend() {
  if (!backend || backend.exitCode !== null) return
  const exited = once(backend, 'exit')
  backend.kill('SIGTERM')
  await exited
}
async function write<T>(
  request: APIRequestContext,
  path: string,
  data: unknown,
  method = 'POST',
): Promise<T> {
  const response = await request.fetch(`${origin}/api${path}`, { method, headers, data })
  expect(response.ok(), `${method} ${path} ${await response.text()}`).toBe(true)
  return response.json()
}
async function read<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(`${origin}/api${path}`)
  expect(response.ok(), `${path} ${await response.text()}`).toBe(true)
  return response.json()
}
function fixtureSeed(secret:string) {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  return Buffer.from((Array.from(secret,char=>alphabet.indexOf(char).toString(2).padStart(5,'0')).join('').match(/.{1,8}/g)??[])
    .map(value=>Number.parseInt(value,2)))
}
const currentTotp=(value:Buffer)=>totpAt(value,Math.floor(Date.now()/30_000))
async function controlRequest(context:BrowserContext,action:string,payload:object) {
  return context.request.post(origin+'/api/admin/changes',{headers,data:{action,payload,confirm:true,reason:'Fictional verification of platform permissions.'}})
}
async function setupOwner(context:BrowserContext,page?:Page) {
  if(ownerCookie) {
    await context.addCookies([ownerCookie])
    const auth=await read<{user:{recent:boolean}|null}>(context.request,'/admin/auth')
    if(auth.user&&!auth.user.recent) {
      const response=await context.request.post(origin+'/api/admin/reauthenticate',{headers,
        data:{password:controlOwner.password,code:currentTotp(ownerSeed)}})
      expect(response.status()).toBe(204)
      ownerCookie=(await context.cookies()).find(cookie=>cookie.name==='br_control')
    }
    return
  }
  const operatorCode=randomBytes(16).toString('hex')
  const path=join(dir,'operator.fixture')
  writeFileSync(path,operatorCode,{mode:0o600})
  execFileSync(process.execPath,['--import','tsx','server/control-provision.ts',controlOwner.email,path,'--confirm'],
    {env:{...process.env,...databaseEnv(),NODE_ENV:'test',PUBLIC_ORIGIN:origin,QA_EMAIL_OUTBOX:join(dir,'emails.jsonl'),
      BYTERIVAL_CONTROL_KEY:controlKey,BYTERIVAL_CONFIRM_PRODUCTION_ADMIN:'yes'},encoding:'utf8'})
  const link=await emailLink(controlOwner.email,'admin-setup')
  const token=emailToken(link)
  const {secret}=await write<{secret:string}>(context.request,'/admin/setup/prepare',{token,operatorCode})
  ownerSeed=fixtureSeed(secret)
  const password=controlOwner.password
  if(page) {
    await page.goto(link)
    await page.getByLabel('Private setup code').fill(operatorCode)
    await page.getByRole('button',{name:'Continue',exact:true}).click()
    await expect(page.getByRole('img',{name:'Authenticator setup QR code'})).toBeVisible()
    await page.getByLabel('Password',{exact:true}).fill(password)
    await page.getByLabel('Repeat password').fill(password)
    const codeField=page.getByLabel('Authenticator code',{exact:true})
    await expect(codeField).toHaveAttribute('maxlength','6')
    await expect(codeField).toHaveAccessibleDescription('Enter the six digits currently shown in your authenticator app.')
    await codeField.fill('ABCDEF')
    expect(await codeField.evaluate((field:HTMLInputElement)=>field.validity.patternMismatch)).toBe(true)
    await codeField.fill(currentTotp(ownerSeed))
    await page.getByRole('button',{name:'Complete setup',exact:true}).click()
    await expect(page.getByRole('heading',{name:'Recovery codes'})).toBeVisible()
    await page.getByRole('button',{name:'Open Control Center'}).click()
    await expect(page.getByRole('heading',{name:'ByteRival Control Center'})).toBeVisible()
  } else {
    const result=await write<{recovery:string[]}>(context.request,'/admin/setup/finish',
      {token,operatorCode,password,confirmPassword:password,code:currentTotp(ownerSeed)})
    expect(result.recovery).toHaveLength(10)
  }
  ownerCookie=(await context.cookies()).find(cookie=>cookie.name==='br_control')
  expect(ownerCookie?.httpOnly).toBe(true)
}
async function observeSocket(
  context: BrowserContext,
  room: string,
  role: 'host' | 'student' = 'student',
) {
  const cookies = (await context.cookies(origin)).map((c) => `${c.name}=${c.value}`).join('; ')
  const socket = io(origin, {
    auth: { room, role },
    transports: ['websocket'],
    extraHeaders: { Origin: origin, Cookie: cookies },
    reconnection: false,
    autoConnect: false,
  })
  return socket
}
async function expectSocketError(socket: Socket, expected: RegExp) {
  try {
    const error = new Promise<Error>((resolve) => socket.once('connect_error', resolve))
    socket.connect()
    const reason = await error
    expect(reason.message).toMatch(expected)
  } finally {
    socket.close()
  }
}
async function joinVerifiedStudent(page: Page, pin: string, code: string) {
  const { id } = await write<{ id: string }>(page.request, '/join', { pin, code })
  await page.goto(`${origin}/play/${id}`)
  await expect(page.getByRole('heading', { name: 'Waiting for the lecturer' })).toBeVisible()
}
async function joinByNicknameInArmenian(page: Page, pin: string, nickname: string, screenshot?: string) {
  await page.goto(`${lanOrigin}/join`)
  await page.getByRole('combobox', { name: /^(Language|Լեզու)$/ }).selectOption('hy')
  await expect(page.locator('html')).toHaveAttribute('lang', 'hy')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Մտի՛ր արենա։' })).toBeVisible()
  await page.getByLabel('Խաղի PIN կոդ').fill(pin)
  await page.getByLabel('Մականուն', { exact: true }).fill(nickname)
  const picker = page.locator('.neural-character-trigger')
  await picker.click()
  const character = page.getByRole('dialog').locator('button').filter({ has: page.locator('img[src="/assets/emoji/6.png"]') })
  await character.click()
  await expect(character).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.neural-picker-actions button.primary').click()
  if (screenshot) await page.screenshot({ path: screenshot, fullPage: true })
  await page.getByRole('button', { name: 'Մտնել արենա' }).click()
  await expect(page.getByRole('heading', { name: 'Սպասում ենք դասախոսին' })).toBeVisible()
  await expectNoOverflow(page)
}
async function confirmPublish(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Publish quiz' })
  await dialog.getByRole('button', { name: 'Publish quiz', exact: true }).click()
  await expect(dialog.getByRole('status')).toContainText('Quiz published successfully!')
  await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}
async function expectNoOverflow(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
    .toBeLessThanOrEqual(1)
}
async function checkResponsiveLayouts(
  page: Page,
  testInfo: { outputPath: (name: string) => string },
  name: string,
) {
  for (const language of ['en', 'hy']) {
    await page.getByRole('combobox', { name: /^(Language|Լեզու)$/ }).selectOption(language)
    for (const width of [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920, 2560]) {
      await page.setViewportSize({ width, height: 1000 })
      await expectNoOverflow(page)
      const fontSize = await page.evaluate(() =>
        parseFloat(getComputedStyle(document.documentElement).fontSize),
      )
      expect(fontSize).toBeCloseTo(Math.min(20, Math.max(16, 10 + width / 200)), 1)
      const overlappingControls = await page.evaluate(() => {
        const groups = document.querySelectorAll('.aurora-nav-tools, .topbar-actions, .page-header > .header-actions, .editor-toolbar, .arena-controls')
        return Array.from(groups).some((group) => {
          const boxes = Array.from(group.children, (element) => element.getBoundingClientRect())
            .filter((box) => box.width && box.height)
          return boxes.some((box, index) => boxes.slice(index + 1).some((other) =>
            Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1 &&
            Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1))
        })
      })
      expect(overlappingControls).toBe(false)
      if (width === 390 || width === 1920) {
        await page.screenshot({
          path: testInfo.outputPath(`${name}-${language}-${width}.png`),
          fullPage: true,
        })
      }
    }
  }
  await page.getByRole('combobox', { name: /^(Language|Լեզու)$/ }).selectOption('en')
  await page.setViewportSize({ width: 1440, height: 950 })
}
test.beforeAll(async () => {
  const { mkdirSync } = await import('node:fs')
  mkdirSync(join(process.cwd(), 'data'), { recursive: true })
  dir = mkdtempSync(dbRoot)
  const provisioned = execFileSync(
    process.execPath,
    ['--import', 'tsx', 'server/create-lecturer.ts', 'teacher@test.invalid', 'Casey Teacher'],
    { env: { ...process.env, ...databaseEnv() }, encoding: 'utf8' },
  )
  lecturerPassword = /^Password +([^\s]+)$/m.exec(provisioned)?.[1] ?? ''
  expect(lecturerPassword).toHaveLength(24)
  await startBackend()
})
test.afterAll(async () => {
  await stopBackend()
  if (postgresTest && (process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL)) {
    const { default: pg } = await import('pg')
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL })
    try { await client.connect(); await client.query(`DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`) }
    finally { await client.end() }
  }
  if (dir) rmSync(dir, { recursive: true, force: true })
})
test('one lecturer and five students complete a persistent ranked game', async ({
  browser,
}, testInfo) => {
  const teacher = await browser.newContext({
    viewport: { width: 1440, height: 950 },
    reducedMotion: 'reduce',
  })
  const host = await teacher.newPage()
  const students = await Promise.all(
    Array.from({ length: 5 }, () =>
      browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        reducedMotion: 'reduce',
      }),
    ),
  )
  const pages = await Promise.all(students.map((s) => s.newPage()))
  const errors: string[] = []
  for (const page of [host, ...pages]) page.on('pageerror', (error) => errors.push(error.message))
  try {
    await host.goto(origin)
    await expect(host.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible()
    await expect(host.getByRole('link', { name: 'ByteRival', exact: true })).toBeVisible()
    await host.getByRole('combobox', { name: 'Appearance' }).selectOption('dark')
    await host.screenshot({ path: testInfo.outputPath('landing-dark.png') })
    await host.getByRole('combobox', { name: 'Appearance' }).selectOption('light')
    await checkResponsiveLayouts(host, testInfo, 'login-scale')
    await expect(host.getByRole('button', { name: /create lecturer|set up/i })).toHaveCount(0)
    const publicSetup = await teacher.request.post(`${origin}/api/setup`, { headers, data: {} })
    expect(publicSetup.status()).toBe(401)
    await host.getByLabel('Email address').fill('teacher@test.invalid')
    await host.getByLabel('Password').fill(lecturerPassword)
    await host.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(host.getByRole('heading', { name: 'Welcome back, Casey' })).toBeVisible({ timeout: 30000 })
    const initial = await read<Dashboard>(teacher.request, '/dashboard')
    expect(initial.metrics).toMatchObject({ courses: 6, groups: 0, students: 0, quizzes: 0 })
    await host.screenshot({ path: testInfo.outputPath('dashboard.png') })
    await host.getByRole('combobox', { name: 'Appearance' }).selectOption('dark')
    await expect(host.locator('html')).toHaveAttribute('data-theme', 'dark')
    await host.screenshot({ path: testInfo.outputPath('dashboard-dark.png') })
    await host.reload()
    await expect(host.getByRole('heading', { name: 'Welcome back, Casey' })).toBeVisible()
    await expect(host.locator('html')).toHaveAttribute('data-theme', 'dark')
    await host.emulateMedia({ colorScheme: 'light' })
    await host.getByRole('combobox', { name: 'Appearance' }).selectOption('system')
    await expect(host.locator('html')).toHaveAttribute('data-theme', 'light')
    await checkResponsiveLayouts(host, testInfo, 'dashboard-scale')
    const rejected = await pages[0].request.get(`${origin}/api/dashboard`)
    expect(rejected.status()).toBe(401)
    expect(
      (
        await teacher.request.post(`${origin}/api/courses`, {
          headers: { Origin: 'https://other.invalid' },
          data: {},
        })
      ).status(),
    ).toBe(403)
    const course = await write<{ id: string }>(teacher.request, '/courses', {
      title: 'Browser course',
      description: 'Test course',
      color: '#6d48ec',
      artwork: 'code',
    })
    await write(
      teacher.request,
      `/courses/${course.id}`,
      { title: 'Browser course updated', description: 'Test course', color: '#6d48ec', artwork: 'code' },
      'PUT',
    )
    await write(teacher.request, `/courses/${course.id}/archive`, { archived: true }, 'PATCH')
    await write(teacher.request, `/courses/${course.id}/archive`, { archived: false }, 'PATCH')
    const [mainCourse] = initial.courses
    await host.getByRole('button', { name: 'Menu', exact: true }).click()
    await host.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Courses', exact: true }).click()
    await host.screenshot({ path: testInfo.outputPath('courses.png') })
    await host.getByRole('link', { name: `Open ${mainCourse.title}` }).click()
    await expect(
      host.getByRole('heading', { name: mainCourse.title, exact: true, level: 1 }),
    ).toBeVisible()
    await host.getByRole('button', { name: 'Create group' }).click()
    await host.getByLabel('Group name').fill('Classroom Alpha')
    await host.getByRole('dialog').getByRole('button', { name: 'Create group' }).click()
    await expect(host.getByRole('heading', { name: 'Classroom Alpha', exact: true })).toBeVisible()
    await host.screenshot({ path: testInfo.outputPath('group.png') })
    const groupId = host.url().split('/').at(-1)!
    const outside = await write<{ id: string }>(teacher.request, '/groups', {
      course_id: mainCourse.id,
      name: 'Classroom Beta',
      color: '#6d48ec',
    })
    await host.getByRole('button', { name: 'Students', exact: true }).click()
    await host.getByRole('button', { name: 'Add student', exact: true }).click()
    await host.getByLabel('First name').fill('Player')
    await host.getByLabel('Last name').fill('One')
    await host.getByRole('dialog').getByRole('button', { name: 'Add student', exact: true }).click()
    const codeBox = host.getByRole('dialog', { name: 'Student access code' })
    await expect(codeBox).toBeVisible()
    const firstCode = (await codeBox.locator('code').textContent())!
    await codeBox.getByRole('button', { name: 'Done' }).click()
    const more = await write<{ id: string; code: string }[]>(teacher.request, '/students/import', {
      group_id: groupId,
      students: ['Two', 'Three', 'Four', 'Five'].map((last_name) => ({
        first_name: 'Player',
        last_name,
      })),
    })
    const outsideStudent = await write<{ id: string; code: string }>(teacher.request, '/students', {
      first_name: 'Outside',
      last_name: 'Student',
      group_id: outside.id,
    })
    await write(
      teacher.request,
      `/students/${more[0].id}`,
      { first_name: 'Player', last_name: 'Two' },
      'PUT',
    )
    await write(teacher.request, `/students/${more[3].id}/archive`, { archived: true }, 'PATCH')
    await write(teacher.request, `/students/${more[3].id}/archive`, { archived: false }, 'PATCH')
    const codes = [firstCode, ...more.map((s) => s.code)]
    await host.getByRole('link', { name: 'Create quiz', exact: true }).click()
    await host.getByLabel('Quiz title').fill(quizName)
    await host.getByRole('radio', { name: /Speed Based/ }).check()
    await host.getByRole('button', { name: 'Create draft' }).click()
    await expect(host.getByRole('heading', { name: quizName, exact: true })).toBeVisible()
    const quizId = host.url().match(/\/quizzes\/([^/]+)\/edit/)![1]
    await host.getByRole('button', { name: 'Publish quiz' }).click()
    await expect(host.getByRole('dialog').getByRole('alert')).toContainText('needs a prompt')
    await host.getByRole('button', { name: 'Go to question 1' }).click()
    await host.getByLabel('Question text').fill(questionText)
    await host.getByText('Question media and explanation', { exact: true }).click()
    await host.getByRole('button', { name: /^Question image/ }).setInputFiles({
      name: 'two-frames.gif', mimeType: 'image/gif', buffer: animatedFixture,
    })
    await host.getByLabel('Accessible description').fill('Alternating black and white pixels')
    await host.getByLabel('Media caption').fill('Fictional classroom animation')
    await host.screenshot({ path: testInfo.outputPath('media-editor.png') })
    for (const [i, text] of [correct, 'A color theme', 'A page refresh', 'A network cable'].entries())
      await host.getByRole('textbox', { name: `Answer ${i + 1}`, exact: true }).fill(text)
    await host.getByRole('button', { name: 'Add question' }).click()
    await host.getByLabel('Question text').fill('Արդյո՞ք 2 + 2 = 4։')
    await host.getByLabel('Question type').selectOption('boolean')
    // Keep the automatic timer check while allowing the remote test backend
    // to deliver the question and receive the answer over its longer link.
    await host.getByLabel('Time limit (seconds)').fill(postgresTest ? '12' : '5')
    await host.getByLabel('Scoring mode').selectOption('accuracy')
    await expect
      .poll(async () => {
        const q = await read<{ questions: Question[] }>(teacher.request, `/quizzes/${quizId}`)
        return q.questions[1]?.text
      })
      .toBe('Արդյո՞ք 2 + 2 = 4։')
    await host.getByRole('button', { name: 'Publish quiz' }).click()
    await confirmPublish(host)
    await expect(host.getByText('Published · 2 questions')).toBeVisible()
    const mediaUrl = (await read<{ questions: Question[] }>(teacher.request, `/quizzes/${quizId}`)).questions[0].image!
    expect(mediaUrl).toMatch(/^\/media\//)
    expect((await teacher.request.get(origin + mediaUrl)).headers()['content-type']).toBe('image/gif')
    expect((await pages[0].request.get(origin + mediaUrl)).status()).toBe(404)
    await checkResponsiveLayouts(host, testInfo, 'editor-scale')
    await host.getByRole('button', { name: 'Host live', exact: true }).click()
    await expect(host.getByRole('dialog', { name: 'Host a live quiz' })).toBeVisible()
    await expect(
      host.getByRole('dialog').getByRole('combobox', { name: 'Group', exact: true }),
    ).toHaveValue(groupId)
    await host.getByRole('radio', { name: 'Space' }).check()
    await host.getByRole('button', { name: 'Create private room' }).click()
    await expect(host.getByRole('heading', { name: quizName, exact: true })).toBeVisible()
    await expect(host).toHaveURL(/\/host\/[a-f0-9-]+$/)
    const game = host.url().split('/').at(-1)!
    await useHistoricalAnswerPolicy(game)
    const pin = (await host.getByTestId('room-pin').textContent())!
    expect(pin).toMatch(/^\d{6}$/)
    await expect(host.getByRole('img', { name: 'Scan the QR code to join' })).toBeVisible()
    const isolated = await write<{ id: string }>(teacher.request, `/quizzes/${quizId}/assign`, {
      group_id: outside.id,
    })
    const unrelated = await write<{ id: string; pin: string }>(teacher.request, '/games', {
      assignment_id: isolated.id,
    })
    expect(unrelated.pin).not.toBe(pin)
    const invalidPin = String((Number(pin) + 1) % 1000000).padStart(6, '0')
    const bad = await pages[0].request.post(`${origin}/api/join`, {
      headers,
      data: { pin: invalidPin === unrelated.pin ? '000001' : invalidPin, code: codes[0] },
    })
    expect(bad.status()).toBe(404)
    const wrongGroup = await pages[0].request.post(`${origin}/api/join`, {
      headers,
      data: { pin, code: outsideStudent.code },
    })
    expect(wrongGroup.status()).toBe(403)
    await Promise.all(
      pages.map((page, i) =>
        i === 4
          ? joinByNicknameInArmenian(page, pin, 'LAN Player', testInfo.outputPath('characters-mobile.png'))
          : joinVerifiedStudent(page, pin, codes[i]),
      ),
    )
    await expect(host.getByText('5 connected')).toBeVisible()
    await expect(pages[0].locator('main')).toHaveAttribute('data-arena-theme', 'space')
    await expect(pages[0].getByText(/focus changes are recorded/)).toBeVisible()
    expect(await pages[0].getByRole('heading', { name: 'Waiting for the lecturer' }).evaluate((el) =>
      el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true })))).toBe(true)

    await expect(host.getByText('LAN Player')).toBeVisible()
    const repeatedNickname = await pages[0].request.post(`${lanOrigin}/api/join`, {
      headers: { Origin: lanOrigin },
      data: { pin, nickname: 'lan player' },
    })
    expect(repeatedNickname.status()).toBe(409)
    await expect(host.locator('.player-chip img')).toHaveCount(5)
    await expect(host.locator('.player-chip').filter({ hasText: 'LAN Player' }).locator('img')).toHaveAttribute('src', '/assets/emoji/6.png')
    expect((await pages[0].request.get(origin + mediaUrl)).status()).toBe(404)
    await expectNoOverflow(pages[0])
    await host.screenshot({ path: testInfo.outputPath('host-lobby.png') })
    await checkResponsiveLayouts(host, testInfo, 'lobby-scale')
    await expectSocketError(await observeSocket(students[0], unrelated.id), /unauthorized/)
    await expectSocketError(await observeSocket(students[0], game, 'host'), /unauthorized/)
    const forbidden = await pages[0].request.post(`${origin}/api/games/${game}/action`, {
      headers,
      data: { action: 'start' },
    })
    expect(forbidden.status()).toBe(401)
    const watcher = await observeSocket(teacher, game, 'host')
    let finalHostState: GameState | undefined
    watcher.on('room:state', (state) => {
      finalHostState = state
    })
    watcher.connect()
    await expect.poll(() => finalHostState?.phase).toBe('LOBBY')
    await host.getByRole('button', { name: 'Start game' }).click()
    await Promise.all(
      pages.map((page) => expect(page.getByRole('heading', { name: questionText })).toBeVisible()),
    )
    await expect.poll(() => finalHostState?.phase).toBe('QUESTION_ACTIVE')
    const attemptKinds = async () => {
      const report = await read<IntegrityReport>(teacher.request, `/integrity/${game}`)
      expect(report.mode).toBe('monitoring')
      return report.rows.find((row) => row.name === 'Player One')?.events
        .filter((event) => event.question_index === 0 && (event.kind === 'copy' || event.kind === 'cut'))
        .map((event) => event.kind)
    }
    expect(await host.getByRole('heading', { name: questionText }).evaluate((el) =>
      el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true })))).toBe(true)
    expect(await pages[0].getByRole('button', { name: correct, exact: true }).evaluate((el) =>
      el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true })))).toBe(false)
    expect(await pages[0].evaluate(() => {
      window.getSelection()?.removeAllRanges()
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      return document.body.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'x', ctrlKey: true, bubbles: true, cancelable: true,
      }))
    })).toBe(false)
    await expect(pages[0].getByText('Copying questions and answer choices is disabled on this screen.')).toBeVisible()
    await expect.poll(attemptKinds).toEqual(['copy', 'cut'])
    await pages[0].getByRole('button', { name: 'Dismiss', exact: true }).click()
    await expect(pages[0].getByRole('img', { name: 'Alternating black and white pixels' })).toBeVisible()
    expect(await pages[0].locator('.question-scene').evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
    expect((await pages[0].request.get(origin + mediaUrl)).headers()['content-type']).toBe('image/gif')
    for (const viewer of [host, pages[0]]) {
      await expect.poll(() => viewer.locator('.question-scene').evaluate((scene) => {
        const caption = scene.querySelector('.question-image .media-caption')
        const answers = scene.querySelector('.game-answers')
        return !!caption && !!answers &&
          caption.getBoundingClientRect().bottom <= answers.getBoundingClientRect().top
      })).toBe(true)
    }
    await host.screenshot({ path: testInfo.outputPath('host-question.png') })
    expect(finalHostState?.question?.answers.every((a) => !('correct' in a))).toBe(true)
    expect(finalHostState?.reveal).toBeUndefined()
    const unauthorized = await watcher
      .timeout(4000)
      .emitWithAck('room:answer', { question: finalHostState?.question?.id, selected: ['x'] })
    expect(unauthorized).toMatchObject({ ok: false, error: expect.stringMatching(/verified player/) })
    await pages[0].screenshot({ path: testInfo.outputPath('student-question.png') })
    await expect(pages[0].getByRole('button', { name: 'Confirm answer' })).toHaveCount(0)
    expect(finalHostState?.submitted).toBe(0)
    await pages[0].getByRole('button', { name: correct, exact: true }).click()
    await expect(pages[0].getByRole('status').filter({ hasText: 'Answer locked' })).toBeVisible()
    await pages[0].screenshot({ path: testInfo.outputPath('instant-answer-locked-mobile.png') })
    const duplicate = await observeSocket(students[0], game)
    await new Promise<void>((resolve) => {
      duplicate.once('connect', resolve)
      duplicate.connect()
    })
    const duplicateResult = await duplicate
      .timeout(4000)
      .emitWithAck('room:answer', { question: finalHostState?.question?.id, selected: ['x'] })
    expect(duplicateResult).toMatchObject({ ok: false, error: expect.stringMatching(/already locked/) })
    duplicate.close()
    await pages[0].reload()
    await expect(pages[0].getByRole('status').filter({ hasText: 'Answer locked' })).toBeVisible()
    await Promise.all([correct, 'A color theme', correct, correct].map(async (name, index) => {
      const player = pages[index + 1]
      await player.getByRole('button', { name, exact: true }).click()
    }))
    await expect(host.getByRole('button', { name: 'Show Top 3' })).toBeVisible()
    await expect(host.getByText('Correct', { exact: true })).toBeVisible()
    await expect(pages[0].locator('.answer-correct')).toBeVisible()
    expect(await pages[0].locator('.answer-correct').evaluate((el) =>
      el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true })))).toBe(false)
    await expect.poll(attemptKinds).toEqual(['copy', 'cut', 'copy'])
    await host.screenshot({ path: testInfo.outputPath('reveal.png') })
    await host.getByRole('button', { name: 'Show Top 3' }).click()
    await expect(host.getByRole('heading', { name: 'Live Top 3' })).toBeVisible()
    await host.screenshot({ path: testInfo.outputPath('live-top-3.png') })
    await expect(host.locator('.round-row')).toHaveCount(3)
    await expect(host.locator('.round-row').first()).toContainText('Player One')
    await host.getByRole('button', { name: 'Next question' }).click()
    await expect(pages[0].getByRole('heading', { name: 'Արդյո՞ք 2 + 2 = 4։' })).toBeVisible()
    await pages[0].getByRole('button', { name: 'True', exact: true }).click()
    await expect(pages[0].getByRole('status').filter({ hasText: 'Answer locked' })).toBeVisible()
    await expect(host.getByRole('button', { name: 'Show Top 3' })).toBeVisible({ timeout: postgresTest ? 25_000 : 7000 })
    await host.getByRole('button', { name: 'Show Top 3' }).click()
    await host.getByRole('button', { name: 'Reveal final podium' }).click()
    await expect(host.getByRole('heading', { name: 'Winner podium' })).toBeVisible()
    await expect(host.locator('.podium-1')).toContainText('Player One')
    await expect(host.locator('.podium-winner')).toHaveCount(3)
    await host.screenshot({ path: testInfo.outputPath('final-podium.png') })
    await pages[0].getByRole('button', { name: 'View group leaderboard' }).click()
    await expect(pages[0].getByRole('heading', { name: 'Classroom Alpha leaderboard' })).toBeVisible()
    const report = await read<SessionReport>(teacher.request, `/reports/${game}`)
    const published = await read<{ questions: Question[] }>(teacher.request, `/quizzes/${quizId}`)
    const first = report.answers.find((a) => a.name === 'Player One' && a.question === questionText)!
    const second = report.answers.find((a) => a.name === 'Player Two')!
    const model = published.questions[0]
    const option = model.answers.find((a) => a.text === correct)!
    expect(first.points).toBe(scoreAnswer(model, [option.id], first.elapsed).points)
    expect(second.elapsed).toBeGreaterThan(first.elapsed)
    expect(report.rankings[0].score).toBe(first.points + 1000)
    expect(report.rankings[0].performance?.achievements.map((a) => a.id)).toContain('champion')
    await expect(pages[0].getByText('Your final result')).toBeVisible()
    const anonymousResult = await browser.newContext()
    try {
      expect((await anonymousResult.request.get(`${origin}/api/player/${game}/results`)).status()).toBe(403)
      expect((await anonymousResult.request.get(`${origin}/api/integrity/${game}`)).status()).toBe(401)
    } finally { await anonymousResult.close() }

    expect(report.answers).toHaveLength(6)
    if (postgresTest) {
      const { default: pg } = await import('pg')
      const connection = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL })
      try {
        await connection.connect()
        const stored = await connection.query(
          `SELECT score::int FROM "${testSchema}".results WHERE game_id=$1 ORDER BY rank`, [game],
        )
        expect(stored.rows.map(({ score }) => score)).toEqual(report.rankings.map(({ score }) => score))
      } finally { await connection.end() }
    }
    const board = await read<Leader[]>(teacher.request, `/groups/${groupId}/leaderboard`)
    expect(board).toHaveLength(4)
    expect(report.rankings.some((row) => row.name === 'LAN Player')).toBe(true)
    expect(board[0].score).toBe(report.rankings[0].score)
    expect(await read<Leader[]>(teacher.request, `/groups/${outside.id}/leaderboard`)).toEqual([])
    await host.getByRole('link', { name: 'View full results' }).click()
    await expect(host.getByRole('heading', { name: quizName, exact: true })).toBeVisible()
    const csv = await teacher.request.get(`${origin}/api/reports/${game}.csv`)
    expect(csv.headers()['content-type']).toMatch(/text\/csv/)
    expect(await csv.text()).toContain('Player One')
    const quizAfter = await read<{ title: string; course_id: string; questions: Question[] }>(
      teacher.request,
      `/quizzes/${quizId}`,
    )
    await write(
      teacher.request,
      `/quizzes/${quizId}`,
      { ...quizAfter, title: 'Edited after the live game' },
      'PUT',
    )
    expect((await read<SessionReport>(teacher.request, `/reports/${game}`)).session.title).toBe(quizName)
    watcher.close()
    await stopBackend()
    await startBackend()
    expect((await teacher.request.get(origin + mediaUrl)).headers()['content-type']).toBe('image/gif')
    await host.reload()
    await expect(host.getByRole('heading', { name: quizName, exact: true })).toBeVisible()
    expect(await read<Leader[]>(teacher.request, `/groups/${groupId}/leaderboard`)).toEqual(board)
    expect(await read<Leader[]>(teacher.request, `/groups/${outside.id}/leaderboard`)).toEqual([])
    const replayAssignment = await write<{ id: string }>(teacher.request, `/quizzes/${quizId}/assign`, {
      group_id: groupId,
    })
    const replay = await write<{ id: string; pin: string }>(teacher.request, '/games', {
      assignment_id: replayAssignment.id,
    })
    await joinVerifiedStudent(pages[0], replay.pin, codes[0])
    await write(teacher.request, `/games/${replay.id}/action`, { action: 'start' })
    await expect(pages[0].getByRole('heading', { name: questionText })).toBeVisible()
    await pages[0].getByRole('button', { name: correct, exact: true }).click()
    await write(teacher.request, `/games/${replay.id}/action`, { action: 'finish' })
    expect(await read<Leader[]>(teacher.request, `/groups/${groupId}/leaderboard`)).toEqual(board)
    await write(
      teacher.request,
      `/reports/${game}/eligibility`,
      { invalidated: true, reason: 'Verification exclusion' },
      'PATCH',
    )
    expect(
      (await read<Leader[]>(teacher.request, `/groups/${groupId}/leaderboard`))[0].score,
    ).toBeLessThan(board[0].score)
    await write(
      teacher.request,
      `/reports/${game}/eligibility`,
      { invalidated: false, reason: 'Verification restore' },
      'PATCH',
    )
    expect(await read<Leader[]>(teacher.request, `/groups/${groupId}/leaderboard`)).toEqual(board)
    const nicknameResult = report.rankings.find((row) => row.name === 'LAN Player')!
    expect(nicknameResult.score).toBeGreaterThan(0)
    const studentId = more[3].id
    const linkPath = `/reports/${game}/participants/${nicknameResult.id}/student`
    const linkResult = (studentId: string, request: APIRequestContext = teacher.request) =>
      request.put(`${origin}/api${linkPath}`, { headers, data: { studentId } })
    expect((await linkResult(studentId, pages[0].request)).status()).toBe(401)
    expect((await linkResult(outsideStudent.id)).status()).toBe(404)
    expect((await linkResult(more[0].id)).status()).toBe(409)

    await host.getByRole('button', { name: 'Link LAN Player to a student' }).click()
    const association = host.getByRole('dialog', { name: 'Link LAN Player to a student' })
    await association
      .getByRole('combobox', { name: 'Student', exact: true })
      .selectOption(studentId, { timeout: postgresTest ? 20_000 : 5000 })
    await association.getByRole('button', { name: 'Save link' }).click()
    const cell = host.getByRole('row').filter({ has: host.getByText('LAN Player', { exact: true }) })
    await expect(cell.getByRole('link', { name: 'Player Five' })).toBeVisible()
    const credited = async () =>
      (await read<Leader[]>(teacher.request, `/groups/${groupId}/leaderboard`)).find(
        (row) => row.id === studentId,
      )
    expect(await credited()).toMatchObject({ score: nicknameResult.score, played: 1 })
    const guestGroupAccess = await pages[4].request.get(`${lanOrigin}/api/player/${game}/leaderboard`)
    expect(guestGroupAccess.status()).toBe(403)

    const followUp = await write<{ id: string }>(teacher.request, `/quizzes/${quizId}/assign`, {
      group_id: groupId,
      name: 'Follow-up round',
    })
    const nextGame = await write<{ id: string; pin: string }>(teacher.request, '/games', {
      assignment_id: followUp.id,
    })
    await useHistoricalAnswerPolicy(nextGame.id)
    await joinByNicknameInArmenian(pages[4], nextGame.pin, 'A Different Nickname')
    await write(teacher.request, `/games/${nextGame.id}/action`, { action: 'start' })
    await expect(pages[4].getByRole('heading', { name: questionText })).toBeVisible()
    await pages[4].getByRole('button', { name: correct, exact: true }).click()
    await expect(pages[4].locator('.game-feedback')).toContainText('Ճիշտ է։')
    await write(teacher.request, `/games/${nextGame.id}/action`, { action: 'finish' })
    const followUpReport = await read<SessionReport>(teacher.request, `/reports/${nextGame.id}`)
    const followUpNickname = followUpReport.rankings[0]
    expect(followUpNickname.score).toBeGreaterThan(0)
    await write(
      teacher.request,
      `/reports/${nextGame.id}/participants/${followUpNickname.id}/student`,
      { studentId },
      'PUT',
    )
    expect(await credited()).toMatchObject({
      score: nicknameResult.score + followUpNickname.score,
      played: 2,
    })
    expect(
      (await read<StudentProfile>(teacher.request, `/students/${studentId}`)).history.map(
        (entry) => entry.id,
      ),
    ).toEqual([nextGame.id, game])

    await cell.getByRole('button', { name: 'Change student for LAN Player' }).click()
    await association.getByRole('button', { name: 'Remove link' }).click()
    await expect(cell.getByRole('button', { name: 'Link LAN Player to a student' })).toBeVisible()
    await host.screenshot({ path: testInfo.outputPath('session-report.png') })
    expect(await credited()).toMatchObject({ score: followUpNickname.score, played: 1 })
    await host.getByRole('button', { name: 'Share leaderboard', exact: true }).click()
    const share = host.getByRole('dialog', { name: 'Share leaderboard' })
    await share.getByRole('button', { name: 'Enable sharing' }).click()
    await expect(share.getByRole('img', { name: 'Scan to open the group leaderboard' })).toBeVisible()
    const handoff = new URL(await share.getByRole('textbox', { name: 'Leaderboard link' }).inputValue())
    expect(handoff.hostname).not.toBe('localhost')
    const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    try {
      const publicPage = await guest.newPage()
      await publicPage.goto(origin + handoff.pathname)
      await expect(publicPage.getByRole('heading', { name: 'Classroom Alpha', exact: true })).toBeVisible()
      await expect(publicPage.getByText('Player One')).toBeVisible()
      await publicPage.screenshot({ path: testInfo.outputPath('shared-leaderboard-mobile.png') })
      const publicPath = `${origin}/api/shared-leaderboard/${handoff.pathname.split('/').at(-1)}`
      const response = await guest.request.get(publicPath)
      expect(response.headers()['x-robots-tag']).toContain('noindex')
      expect(Object.keys((await response.json()).rows[0]).sort()).toEqual(['avatar', 'name', 'played', 'rank', 'score'])
      await share.getByRole('button', { name: 'Revoke link' }).click()
      await expect(share.getByRole('button', { name: 'Enable sharing' })).toBeVisible()
      expect((await guest.request.get(publicPath)).status()).toBe(404)
    } finally { await guest.close() }
    await host.goto(`${origin}/quizzes/${quizId}/edit`)
    await host.getByLabel('Question type').selectOption('code')
    const codeEditor = host.locator('.code-editor-panel')
    await codeEditor.getByLabel('Programming language').selectOption('HTML')
    const literal = '<script>window.byteRivalInjected = true</script>\n<main>Quiz text</main>'
    await codeEditor.getByLabel('Programming code').fill(literal)
    await expect(codeEditor.locator('.numbered-code')).toContainText('window.byteRivalInjected = true')
    expect(await host.evaluate(() => 'byteRivalInjected' in window)).toBe(false)
    await expect.poll(async () => (await read<{ questions: Question[] }>(teacher.request, `/quizzes/${quizId}`))
      .questions[0]?.code).toBe(literal)
    const saved = await read<{ questions: Question[] }>(teacher.request, `/quizzes/${quizId}`)
    const [template] = saved.questions
    const poll: Question = { ...template, id: 'classroom-poll', type: 'poll', text: 'Which study format do you prefer?',
      code: '', image: null, caption: '', answers: [
        { id: 'pairs', text: 'Study in pairs', correct: false },
        { id: 'alone', text: 'Study alone', correct: false },
      ] }
    const sample = { ...saved, course_id: mainCourse.id, title: 'Multimedia export source', questions: [poll, ...saved.questions] }
    const exportSource = await write<{ id: string }>(teacher.request, '/quizzes', sample)
    for (const format of ['JSON', 'CSV']) {
      await host.goto(`${origin}/quizzes/${exportSource.id}/edit`)
      const started = host.waitForEvent('download')
      await host.getByRole('button', { name: 'Export ' + format, exact: true }).click()
      const exported = await started
      expect(exported.suggestedFilename()).toBe('byterival-questions.' + format.toLowerCase())
      const target = await write<{ id: string }>(teacher.request, '/quizzes', { ...sample, title: format + ' import', questions: [] })
      await host.goto(`${origin}/quizzes/${target.id}/edit`)
      await host.getByRole('button', { name: 'Import questions', exact: true }).click()
      const importer = host.getByRole('dialog', { name: 'Import questions' })
      const { readFile } = await import('node:fs/promises')
      await importer.getByLabel('Questions file').setInputFiles({
        name: exported.suggestedFilename(), mimeType: format === 'JSON' ? 'application/json' : 'text/csv',
        buffer: await readFile(await exported.path()),
      })
      await importer.getByRole('button', { name: 'Import questions', exact: true }).click()
      await expect.poll(async () => {
        const imported = (await read<{ questions: Question[] }>(teacher.request, `/quizzes/${target.id}`)).questions
        return imported.map((q) => ({
          id: q.id, answers: q.answers.map((a) => a.id), type: q.type, image: q.image ?? null, code: q.code,
          alt: q.imageAlt ?? '', caption: q.caption ?? '',
        }))
      }).toEqual(sample.questions.map((q) => ({
        id: q.id, answers: q.answers.map((a) => a.id), type: q.type, image: q.image ?? null, code: q.code,
        alt: q.imageAlt ?? '', caption: q.caption ?? '',
      })))
    }
    await write(teacher.request, `/quizzes/${quizId}`, { ...saved, questions: [poll] }, 'PUT')
    await write(teacher.request, `/quizzes/${quizId}/publish`, { published: true }, 'PATCH')
    const rankingsBeforePoll = await read<Leader[]>(teacher.request, `/groups/${groupId}/leaderboard`)
    const pollRoom = await write<{ id: string; pin: string }>(teacher.request, '/games', { assignment_id: replayAssignment.id, monitoring: 'off' })
    await host.goto(`${origin}/host/${pollRoom.id}`)
    await joinVerifiedStudent(pages[0], pollRoom.pin, codes[0])
    await host.getByRole('button', { name: 'Start game' }).click()
    const vote = pages[0].getByRole('button', { name: 'Study in pairs', exact: true })
    await expect(vote).toBeVisible()
    expect(await vote.evaluate((el) =>
      el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true })))).toBe(false)
    expect(await read<IntegrityReport>(teacher.request, `/integrity/${pollRoom.id}`)).toMatchObject({ mode: 'off', rows: [] })
    await vote.click()
    await expect(host.getByText(/100%.*Most popular/)).toBeVisible()
    await expect(pages[0].getByText('1 vote submitted')).toBeVisible()
    await host.screenshot({ path: testInfo.outputPath('fun-poll-results.png') })
    await host.getByRole('button', { name: 'Finish quiz' }).click()
    await expect(host.getByRole('heading', { name: 'Winner podium' })).toHaveCount(0)
    expect((await read<SessionReport>(teacher.request, `/reports/${pollRoom.id}`)).rankings).toEqual([])
    expect(await read<Leader[]>(teacher.request, `/groups/${groupId}/leaderboard`)).toEqual(rankingsBeforePoll)
    expect(errors).toEqual([])
  } finally {
    await Promise.all([teacher, ...students].map((context) => context.close()))
  }
})

test('interactive gameplay, private fair play, bank and analytics', async ({ browser }, testInfo) => {
  const staff = await browser.newContext({ viewport: { width: 1440, height: 950 } })
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
  const output = (name: string) => testInfo.outputPath(name + '.png')
  const host = await staff.newPage()
  const student = await phone.newPage()
  try {
    await write(staff.request, '/login', { email: 'teacher@test.invalid', password: lecturerPassword })
    const dashboard = await read<Dashboard>(staff.request, '/dashboard')
    const course = dashboard.courses[0]
    const group = await write<{ id: string }>(staff.request, '/groups', { course_id: course.id, name: 'Interactive Lab', color: '#6d48ec' })
    const base = { seconds: 25, points: 1000, mode: 'accuracy', shuffle: true, code: '', explanation: '', topic: 'Technical concepts',
      answers: [], difficulty: 'easy', tags: ['classroom'] } as const
    const typed = { ...base, id: 'format', type: 'typed', text: 'Convert decimal 13 to binary.',
      interaction: { kind: 'typed', accepted: ['1101'], caseSensitive: true, collapseSpaces: false } }
    const puzzle = { ...base, id: 'procedure', type: 'puzzle', text: 'Arrange this C snippet.', language: 'C',
      interaction: { kind: 'puzzle', items: [{ id: 'a', text: 'int x = 1;' }, { id: 'b', text: 'x++;' }, { id: 'c', text: 'return x;' }],
        sequences: [['a', 'b', 'c']] } }
    const match = { ...base, id: 'pair', type: 'match', text: 'Match the command to its action.',
      interaction: { kind: 'match', left: [{ id: 'l1', text: 'pwd' }, { id: 'l2', text: 'ls' }],
        right: [{ id: 'r1', text: 'Print directory' }, { id: 'r2', text: 'List files' }], pairs: [['l1', 'r1'], ['l2', 'r2']] } }
    await write(staff.request, '/question-bank', [typed, puzzle, match].map((question) => ({ course_id: course.id, question })))
    await host.goto(origin + '/question-bank')
    await expect(host.getByRole('heading', { name: 'Question Bank' })).toBeVisible()
    await host.getByLabel('Tag', { exact: true }).fill('classroom')
    await host.getByRole('button', { name: 'Apply filters' }).click()
    await expect(host.locator('.bank-card')).toHaveCount(3)
    await host.screenshot({ path: output('bank-filters') })
    for (const prompt of [typed.text, puzzle.text, match.text]) {
      const card = host.locator('.bank-card').filter({ hasText: prompt })
      await card.getByRole('button', { name: 'Edit', exact: true }).click()
      await host.getByRole('dialog').screenshot({ path: output('editor-' + prompt.split(' ')[0].toLowerCase()) })
      await host.getByRole('dialog').getByRole('button', { name: 'Close dialog', exact: true }).click()
      await card.getByRole('checkbox').check()
    }
    await host.getByRole('button', { name: 'Use selected questions' }).click()
    await host.getByLabel('New quiz title').fill('V1.3 browser workshop')
    await host.getByLabel('Course for new quiz').selectOption(course.id)
    await host.getByRole('dialog').screenshot({ path: output('bank-create-quiz') })
    await host.getByRole('button', { name: 'Open quiz editor' }).click()
    await expect(host.getByRole('heading', { name: 'V1.3 browser workshop' })).toBeVisible()
    const quizId = host.url().split('/').at(-2)!
    const saved = await read<{ questions: Question[] }>(staff.request, '/quizzes/' + quizId)
    expect(saved.questions.every((q) => q.source?.revision === 1)).toBe(true)
    await host.getByRole('button', { name: 'Publish quiz' }).click()
    await confirmPublish(host)
    await expect(host.getByText('Published · 3 questions')).toBeVisible()
    const assignment = await write<{ id: string }>(staff.request, '/quizzes/' + quizId + '/assign', { group_id: group.id })
    const room = await write<{ id: string; pin: string }>(staff.request, '/games', {
      assignment_id: assignment.id, monitoring: 'strict', fullscreenMonitoring: true,
    })
    await useHistoricalAnswerPolicy(room.id)
    await host.goto(origin + '/host/' + room.id)
    await write(phone.request, '/join', { pin: room.pin, nickname: 'Interactive Guest', avatar: 36 })
    await student.goto(origin + '/play/' + room.id)
    await expect(student.getByRole('heading', { name: 'Waiting for the lecturer' })).toBeVisible()
    const privateReport = await phone.request.get(origin + '/api/integrity/' + room.id)
    expect(privateReport.status()).toBe(401)
    await host.getByRole('button', { name: 'Start game' }).click()
    for (const [index, q] of saved.questions.entries()) {
      await expect(student.getByRole('heading', { name: q.text })).toBeVisible()
      for (const width of [360, 390, 430]) {
        await student.setViewportSize({ width, height: 844 })
        await expectNoOverflow(student)
      }
      await student.setViewportSize({ width: 390, height: 844 })
      await student.screenshot({ path: output(q.type + '-mobile'), fullPage: true })
      if (index === 0) {
        await student.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, value: true })
          document.dispatchEvent(new Event('visibilitychange'))
          window.dispatchEvent(new Event('blur'))
          Object.defineProperty(document, 'hidden', { configurable: true, value: false })
          document.dispatchEvent(new Event('visibilitychange'))
          window.dispatchEvent(new Event('focus'))
        })
        await expect(student.getByText('Fair Play warning')).toBeVisible()
        await student.screenshot({ path: output('fair-play-warning-mobile'), fullPage: true })
        const blocked = await student.locator('[data-quiz-content] h1').evaluate((node) =>
          !node.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true })))
        expect(blocked).toBe(true)
        await expect(student.getByText('Copying questions and answer choices is disabled on this screen.')).toBeVisible()
        await student.screenshot({ path: output('copy-protection-mobile'), fullPage: true })
        await student.evaluate(() => {
          Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: document.documentElement })
          document.dispatchEvent(new Event('fullscreenchange'))
          Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null })
          document.dispatchEvent(new Event('fullscreenchange'))
        })
        await expect(student.getByText('Fullscreen mode was exited.', { exact: false })).toBeVisible()
        await student.screenshot({ path: output('fullscreen-warning-mobile'), fullPage: true })
        const monitor = await staff.newPage()
        await monitor.goto(origin + '/integrity/' + room.id)
        await expect(monitor.getByText('Interactive Guest', { exact: true })).toBeVisible()
        await monitor.screenshot({ path: output('integrity-monitor'), fullPage: true })
        await monitor.getByText('Review activity', { exact: false }).click()
        await expect(monitor.getByText('Copy attempt', { exact: false }).last()).toBeVisible()
        await monitor.screenshot({ path: output('integrity-timeline'), fullPage: true })
        await monitor.close()
      }
      if (q.type === 'typed') {
        const input = student.getByLabel('Your answer', { exact: true })
        const permitted = await input.evaluate((node) => node.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true })))
        expect(permitted).toBe(true)
        await input.fill('1101')
        await input.press('Enter')
      } else if (q.type === 'match') {
        await student.getByRole('button', { name: 'pwd', exact: true }).click()
        await student.getByRole('button', { name: 'Print directory', exact: true }).click()
        await student.getByRole('button', { name: 'ls', exact: true }).click()
        await student.getByRole('button', { name: 'List files', exact: true }).click()
        await student.getByRole('button', { name: 'Submit matches', exact: true }).click()
      } else {
        const order = ['int x = 1;', 'x++;', 'return x;']
        const rows = student.locator('.puzzle-order li')
        for (const [target, text] of order.entries()) {
          const position = (await rows.allTextContents()).findIndex((content) => content.includes(text))
          for (let at = position; at > target; at--) await rows.nth(at).getByRole('button', { name: /Move item .* up/ }).click()
        }
        await student.getByRole('button', { name: 'Submit puzzle', exact: true }).click()
      }
      await expect(host.getByRole('button', { name: 'Show Top 3' })).toBeVisible()
      await host.getByRole('button', { name: 'Show Top 3' }).click()
      await host.getByRole('button', { name: index === 2 ? 'Reveal final podium' : 'Next question' }).click()
    }
    const report = await read<SessionReport>(staff.request, '/reports/' + room.id)
    expect(report.rankings[0]).toMatchObject({ score: 3000, correct: 3, answered: 3 })
    await host.goto(origin + '/question-analytics')
    await host.getByLabel('Session ID').fill(room.id)
    await host.getByRole('button', { name: 'Apply filters' }).click()
    await expect(host.getByText('Technical concepts', { exact: true })).toBeVisible()
    await host.screenshot({ path: output('question-analytics'), fullPage: true })
    const row = host.locator('.report-questions details').filter({ hasText: match.text })
    await row.locator('summary').click()
    await expect(row.getByText('Pair accuracy')).toBeVisible()
    await host.screenshot({ path: output('per-question-analytics'), fullPage: true })
  } finally {
    await Promise.all([staff.close(), phone.close()])
  }
})

test('Student Universe connects lecturer permissions, mobile practice and monthly history', async ({ browser }, testInfo) => {
  const staff = await browser.newContext({ viewport: { width: 1440, height: 950 } })
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', isMobile: true, hasTouch: true })
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const lecturer = await staff.newPage()
  const student = await mobile.newPage()
  const peer = await guest.newPage()
  const status = async (context: BrowserContext, path: string, data: unknown, method = 'POST') =>
    (await context.request.fetch(origin + '/api' + path, { method, headers, data })).status()
  const shot = async (page: Page, name: string) => {
    await expectNoOverflow(page)
    await page.screenshot({ path: testInfo.outputPath(name + '.png'), fullPage: true, animations: 'disabled' })
  }
  try {
    await write(staff.request, '/login', { email: 'teacher@test.invalid', password: lecturerPassword })
    const course = (await read<Dashboard>(staff.request, '/dashboard')).courses[0]
    const group = await write<{ id: string }>(staff.request, '/groups', { course_id: course.id, name: 'Universe fictional class', color: '#6d48ec' })
    const group2 = await write<{ id: string }>(staff.request, '/groups', { course_id: course.id, name: 'Universe other class', color: '#6d48ec' })
    const [amina, boreal] = await Promise.all(['Amina', 'Boreal', 'Cedar'].map((first_name, i) =>
      write<{ id: string }>(staff.request, '/students', { first_name, last_name: 'Fictional', group_id: i === 2 ? group2.id : group.id })))
    const questions: Question[] = ['easy', 'medium', 'hard'].map((difficulty, index) => ({
      id: 'universe-q' + index, text: 'Select one', seconds: 30, points: 1000, mode: 'accuracy', type: 'single',
      difficulty: difficulty as Question['difficulty'], code: '', explanation: 'Practice solution', shuffle: true, topic: 'Numbers',
      answers: [{ id: 'correct', text: 'One', correct: true }, { id: 'wrong', text: 'Two', correct: false }],
    }))
    const quiz = await write<{ id: string }>(staff.request, '/quizzes', { title: 'Fictional Numbers', description: '', course_id: course.id, questions })
    await write(staff.request, '/quizzes/' + quiz.id + '/publish', { published: true }, 'PATCH')
    const password = 'Fictional-Student-Password-1'
    await lecturer.goto('/')
    await expect(lecturer.getByRole('button', { name: 'Menu', exact: true })).toBeVisible()
    await lecturer.bringToFront()
    const wave = lecturer.locator('.welcome-hero .aurora-waves')
    await expect(wave).toHaveCSS('animation-play-state', 'running')
    const firstFrame = await wave.evaluate((element) => getComputedStyle(element).transform)
    await expect.poll(() => wave.evaluate((element) => getComputedStyle(element).transform)).not.toBe(firstFrame)
    await lecturer.getByRole('button', { name: 'Pause Aurora animation' }).click()
    await expect(wave).toHaveCSS('animation-play-state', 'paused')
    await lecturer.getByRole('button', { name: 'Resume Aurora animation' }).click()
    await shot(lecturer, 'lecturer-aurora-hero')
    await lecturer.getByRole('button', { name: 'Menu', exact: true }).click()
    await lecturer.getByText('Student Experience', { exact: true }).click()
    await shot(lecturer, 'grouped-menu')
    await lecturer.getByRole('link', { name: 'Student Accounts', exact: true }).click()
    await expect(lecturer.getByRole('heading', { name: 'Student Accounts', exact: true })).toBeVisible()
    await expect(lecturer.getByText('Amina Fictional', { exact: true })).toBeVisible()
    await shot(lecturer, 'lecturer-student-accounts')
    await student.goto('/student')
    await expect(student.getByRole('heading', { name: 'Student sign in' })).toBeVisible()
    await expect(student.locator('.guest-hero')).toHaveAttribute('data-aurora-running', 'false')
    await expect(student.locator('.guest-aura')).toHaveCSS('animation-name', 'none')
    await shot(student, 'mobile-student-login')
    await student.getByRole('link', { name: 'Create a student account' }).click()
    await expect(student.getByRole('heading', { name: 'Create your student account' })).toBeVisible()
    await shot(student, 'mobile-student-registration')
    await student.getByLabel('First name').fill('Amina')
    await student.getByLabel('Last name').fill('Fictional')
    await student.getByLabel('Email address').fill('amina@fictional.invalid')
    await student.getByLabel('Password', { exact: true }).fill(password)
    await student.getByLabel('Repeat password').fill(password + 'mismatch')
    await student.getByRole('button', { name: 'Create account', exact: true }).click()
    await expect(student.getByText('Passwords do not match.')).toBeVisible()
    await student.getByLabel('Repeat password').fill(password)
    await student.getByRole('button', { name: 'Create account', exact: true }).click()
    await expect(student.getByRole('heading', { name: 'Verify your email' })).toBeVisible()
    const email = 'amina@fictional.invalid'
    expect(await status(mobile, '/student/login', { email, password })).toBe(401)
    const verification = await emailLink(email,'student-registration')
    const token = emailToken(verification)
    expect(await status(guest, '/student/register/email/verify', { token, password:'Wrong registration passphrase' })).toBe(400)
    await student.goto(verification)
    await expect(student.getByLabel('Registration password')).toBeVisible()
    expect(new URL(student.url()).hash).toBe('')
    expect(await status(mobile, '/student/login', { email,password })).toBe(401)
    await student.reload()
    await student.getByLabel('Registration password').fill(password)
    await student.getByRole('button', { name: 'Verify email', exact: true }).click()
    await student.getByRole('link',{name:'Open Student Portal'}).click()
    await expect(student.getByRole('heading',{name:'Join your classroom'})).toBeVisible()
    await student.getByRole('button',{name:'Student navigation'}).click()
    await student.getByRole('link',{name:'Overview',exact:true}).click()
    await expect(student.getByRole('heading', { name: 'Amina Fictional' })).toBeVisible()
    expect(await status(mobile, '/student/register/email/verify', { token,password })).toBe(400)
    await student.getByRole('combobox', { name: 'Appearance' }).selectOption('light')
    await shot(student, 'mobile-student-dashboard-light')
    await student.getByRole('combobox', { name: 'Appearance' }).selectOption('dark')
    await student.getByRole('combobox', { name: 'Language' }).selectOption('hy')
    await shot(student, 'mobile-student-dashboard-dark-hy')
    await student.getByRole('combobox', { name: 'Լեզու' }).selectOption('en')
    expect(await student.request.get('/api/dashboard').then((r) => r.status())).toBe(401)
    expect(await read(mobile.request, '/student/library')).toEqual([])
    const publicId = (await read<{ user: { id: string } }>(mobile.request, '/student/auth')).user.id
    await expect(student.locator('.learner-id code')).toHaveText(publicId)
    expect((await read<{ groups: unknown[] }>(mobile.request, '/student/home')).groups).toEqual([])
    await lecturer.locator('li').filter({ hasText: 'Amina Fictional' }).getByRole('button', { name: 'Link student ID' }).click()
    await lecturer.getByLabel('Student account ID').fill(publicId)
    const consent = await write<{code:string}>(mobile.request,'/student/link-code',{})
    await lecturer.getByLabel('Student linking code').fill(consent.code)
    await lecturer.getByRole('button', { name: 'Verify student account' }).click()
    await expect(lecturer.locator('li').filter({ hasText: 'Amina Fictional' })).toContainText('Verified account')
    await shot(lecturer, 'lecturer-verified-student-id')
    expect(await status(guest, '/student/register', { first_name: 'Boreal', last_name: 'Test',
      email: 'boreal@fictional.invalid', password, confirmPassword: password })).toBe(202)
    expect(await status(guest, '/student/register/verify', { code: await verificationCode('boreal@fictional.invalid') })).toBe(204)
    const guestId = (await read<{ user: { id: string } }>(guest.request, '/student/auth')).user.id
    const borealConsent = await write<{code:string}>(guest.request,'/student/link-code',{})
    expect(await status(staff, '/student-accounts/' + boreal.id + '/verification', { accountId: guestId,linkCode:borealConsent.code }, 'PUT')).toBe(204)
    const replacement = await write<{code:string}>(mobile.request,'/student/link-code',{})
    expect(await status(staff, '/student-accounts/' + boreal.id + '/verification', { accountId: publicId,linkCode:replacement.code }, 'PUT')).toBe(409)
    expect(await status(staff, '/student/register', {
      first_name: 'Cedar', last_name: 'Ungrouped', email: 'cedar@fictional.invalid', password, confirmPassword: password,
    })).toBe(202)
    expect(await status(staff, '/student/register/verify', { code: await verificationCode('cedar@fictional.invalid') })).toBe(204)
    expect(await read(staff.request, '/student/library')).toEqual([])
    expect(await status(staff, '/public-practice/' + quiz.id, { enabled: true }, 'PUT')).toBe(204)
    const publicQuiz = (await read<{ id: string; groupId: string; solo: boolean; multiplayer: boolean }[]>(staff.request, '/student/library'))[0]
    expect(publicQuiz).toMatchObject({ id: quiz.id, solo: true, multiplayer: false })
    expect(await status(staff, '/student/practice', { quiz: quiz.id, group: publicQuiz.groupId, mode: 'classic', kind: 'solo' })).toBe(201)
    expect(await status(staff, '/student/practice', { quiz: quiz.id, group: publicQuiz.groupId, mode: 'classic', kind: 'private' })).toBe(409)
    expect(await status(staff, '/public-practice/' + quiz.id, { enabled: false }, 'PUT')).toBe(204)
    expect(await status(staff, '/practice-permissions/' + quiz.id + '/' + group.id, { solo: true, multiplayer: true }, 'PUT')).toBe(204)
    await student.emulateMedia({ reducedMotion: 'no-preference' })
    await student.goto('/student/practice')
    const modes = student.getByRole('region', { name: 'Choose a game mode' })
    for (const name of [/Lightning Round/, /Level Up Challenge/, /Neural Challenge/]) {
      await expect(modes.getByRole('button', { name })).toBeVisible()
    }
    await expect(student.getByRole('heading', { name: 'Fictional Numbers' })).toBeVisible()
    await shot(student, 'mobile-practice-arena')
    await student.goto('/student/library')
    await expect(student.getByRole('heading', { name: 'Fictional Numbers' })).toBeVisible()
    await shot(student, 'mobile-quiz-library')
    await student.goto('/student/practice')
    await modes.getByRole('button', { name: /Neural Challenge/ }).click()
    await expect(student.getByRole('heading', { name: 'Quizzes for Neural Challenge' })).toBeVisible()
    await student.getByRole('button', { name: 'Create Private Room' }).click()
    await expect(student.getByRole('dialog').getByRole('button', { name: /Neural Challenge/ })).toHaveAttribute('aria-pressed', 'true')
    await shot(student, 'mobile-game-modes')
    await student.getByRole('button', { name: 'Create room' }).click()
    await expect(student.getByRole('heading', { name: 'Practice lobby' })).toBeVisible()
    await expect(student.getByRole('img', { name: 'Scan to join the private room' })).toBeVisible()
    await shot(student, 'mobile-private-lobby-qr')
    const id = student.url().split('/').at(-1)!
    const lobby = await read<{ pin: string }>(mobile.request, '/student/practice/' + id)
    expect(await status(staff, '/student/practice/join', { pin: lobby.pin })).toBe(404)
    await peer.goto('/student/join?pin=' + lobby.pin)
    await expect(peer).toHaveURL(new RegExp('/join\\?pin=' + lobby.pin + '$'))
    await expect(peer.getByText(/^Join as /)).toBeVisible()
    await peer.getByRole('button', { name: 'Enter Arena' }).click()
    await expect(peer.getByRole('heading', { name: 'Practice lobby' })).toBeVisible()
    expect(await status(guest, '/student/practice/' + id + '/action', { action: 'start', index: -1 })).toBe(403)
    await student.getByRole('button', { name: 'Start practice' }).click()
    for (let i = 0; i < questions.length; i++) {
      await expect(student.getByRole('heading', { name: 'Select one' })).toBeVisible()
      await expect(student.getByRole('button', { name: 'One', exact: true })).toBeEnabled()
      await expect(peer.getByRole('button', { name: i ? 'One' : 'Two', exact: true })).toBeEnabled()
      await student.getByRole('button', { name: 'One', exact: true }).click()
      await peer.getByRole('button', { name: i ? 'One' : 'Two', exact: true }).click()
      await expect(student.getByText('Practice solution', { exact: false })).toBeVisible()
      if (i === 0) await shot(student, 'mobile-neural-reveal')
      await student.getByRole('button', { name: i === questions.length - 1 ? 'Finish practice' : 'Next question' }).click()
    }
    await expect(student.getByRole('heading', { name: 'Practice complete' })).toBeVisible()
    await expect(student.getByText('3/3 nodes activated', { exact: false })).toBeVisible()
    await expect(student.getByText('Network complete', { exact: true })).toBeVisible()
    await expect(student.locator('.neural-travel').first()).toHaveCSS('animation-name', 'neural-transmit')
    await expect(student.locator('.practice-confetti i').first()).toHaveCSS('animation-name', 'practice-fall')
    await shot(student, 'mobile-practice-leaderboard')
    await student.reload()
    await expect(student.getByRole('heading', { name: 'Practice complete' })).toBeVisible()
    await student.getByRole('button', { name: 'Review answers' }).click()
    await expect(student.locator('.universe-review li')).toHaveCount(3)
    await student.getByRole('button', { name: 'Rematch' }).click()
    await expect(student.getByRole('heading', { name: 'Practice lobby' })).toBeVisible()
    expect(student.url().endsWith('/' + id)).toBe(false)
    await shot(student, 'mobile-rematch')
    await student.goto('/student/leaderboard')
    await expect(student.getByRole('heading', { name: 'No ranked results for this period' })).toBeVisible()
    await shot(student, 'mobile-monthly-board')
    await lecturer.goto('/quizzes')
    const quizCard = lecturer.locator('tr, .quiz-card').filter({ hasText: 'Fictional Numbers' }).first()
    await expect(quizCard).toBeVisible()
    await quizCard.getByRole('button', { name: 'Host live', exact: true }).click()
    const setup = lecturer.getByRole('dialog')
    await expect(setup.getByLabel('Game format')).toBeVisible()
    await setup.getByLabel('Game format').selectOption('lightning')
    await expect(setup.getByLabel('Seconds per question')).toBeVisible()
    await setup.getByLabel('Require verified student accounts').check()
    await shot(lecturer, 'lecturer-live-mode-selection')
    await setup.getByRole('button', { name: 'Close dialog' }).click()
    const assignment = await write<{ id: string }>(staff.request, '/quizzes/' + quiz.id + '/assign', { group_id: group.id })
    for (const mode of ['lightning','level']) {
      const special = await write<{ id: string }>(staff.request, '/games', {
        assignment_id: assignment.id, gameMode: mode, lightningSeconds: 8, accountOnly: true,
      })
      await lecturer.goto('/host/' + special.id)
      await expect(lecturer.locator('.game-page')).toHaveAttribute('data-game-mode', mode)
      await write(staff.request, '/games/' + special.id + '/action', { action: 'cancel' })
    }
    const official = await write<{ id: string; pin: string }>(staff.request, '/games', {
      assignment_id: assignment.id, ranked: true, gameMode: 'neural', accountOnly: true,
    })
    expect(await status(staff, '/join', { pin: official.pin, useAccount: true })).toBe(403)
    expect(await status(guest, '/join', { pin: official.pin, nickname: 'Not linked to this request' })).toBe(403)
    await student.goto('/join?pin=' + official.pin)
    await expect(student.getByText('Join as Amina Fictional', { exact: true })).toBeVisible()
    await student.getByRole('button', { name: 'Enter Arena', exact: true }).click()
    await expect(student.getByRole('heading', { name: 'Waiting for the lecturer' })).toBeVisible()
    await write(staff.request, '/games/' + official.id + '/action', { action: 'start' })
    await expect(student.getByRole('heading', { name: 'Select one' })).toBeVisible()
    const officialHost = await observeSocket(staff, official.id, 'host')
    let submitted = 0
    officialHost.on('room:state', (state: GameState) => { submitted = state.submitted })
    officialHost.connect()
    try {
      await student.getByRole('button', { name: 'One', exact: true }).click()
      await expect.poll(() => submitted).toBe(1)
      await write(staff.request, '/games/' + official.id + '/action', { action: 'finish' })
    } finally { officialHost.close() }
    await student.goto('/student/leaderboard')
    await expect(student.getByText('Your rank #1', { exact: true })).toBeVisible()
    const rows = await read<{ rows: (Leader & { you: boolean })[] }>(mobile.request, '/student/leaderboard/' + group.id)
    expect(rows.rows.find((row) => row.you)?.score).toBe(1000)
    const report = await read<SessionReport>(staff.request, '/reports/' + official.id)
    expect(report.rankings[0]).toMatchObject({ student: amina.id, score: 1000 })
    await shot(student, 'mobile-official-monthly-leaderboard')

    for (const [mode, name] of [['Lightning Round', 'mobile-lightning'], ['Level Up Challenge', 'mobile-level-up']]) {
      await student.goto('/student/practice')
      await modes.getByRole('button', { name: new RegExp(mode) }).click()
      await student.getByRole('button', { name: 'Practice Alone' }).click()
      await expect(student.getByRole('dialog').getByRole('button', { name: new RegExp(mode) })).toHaveAttribute('aria-pressed', 'true')
      await student.getByRole('dialog').getByRole('button', { name: 'Start practice' }).click()
      await expect(student.getByRole('heading', { name: 'Practice lobby' })).toBeVisible()
      await student.getByRole('button', { name: 'Start practice' }).click()
      await expect(student.getByRole('heading', { name: 'Select one' })).toBeVisible()
      if (mode === 'Lightning Round') {
        const arc = student.locator('.timer-arc')
        await expect(student.locator('.lightning-field path').first()).toHaveCSS('animation-name', 'lightning-track')
        await expect(arc).toBeVisible()
        const firstValue = await arc.getAttribute('stroke-dashoffset')
        await expect.poll(() => arc.getAttribute('stroke-dashoffset')).not.toBe(firstValue)
      } else {
        await expect(student.locator('.practice-stages [data-stage=easy]')).toHaveAttribute('aria-current', 'step')
        await student.getByRole('button', { name: 'One', exact: true }).click()
        await expect(student.getByText('Stage complete', { exact: true })).toBeVisible()
        await student.getByRole('button', { name: 'Next question', exact: true }).click()
        await expect(student.locator('.practice-stages [data-stage=medium]')).toHaveAttribute('aria-current', 'step')
      }
      await shot(student, name)
    }
    await lecturer.goto('/monthly-leaderboard')
    await expect(lecturer.getByRole('heading', { name: 'Monthly Leaderboard' })).toBeVisible()
    await shot(lecturer, 'lecturer-monthly-board')
    await lecturer.goto('/practice-permissions')
    await expect(lecturer.getByRole('heading', { name: 'Practice Permissions' })).toBeVisible()
    await shot(lecturer, 'lecturer-practice-permissions')
    const spare = await write<{ id: string }>(staff.request, '/students', { first_name: 'Unused', last_name: 'Fictional' })
    await write(staff.request, '/students/' + spare.id + '/archive', { archived: true }, 'PATCH')
    await lecturer.goto('/archive')
    await expect(lecturer.getByRole('heading', { name: 'Archive & Trash' })).toBeVisible()
    await expect(lecturer.getByText('Unused Fictional')).toBeVisible()
    await shot(lecturer, 'lecturer-archive')
    await lecturer.getByRole('button', { name: 'Permanent Delete' }).click()
    await lecturer.getByRole('textbox', { name: 'Type DELETE to confirm' }).fill('DELETE')
    await lecturer.getByRole('dialog').getByRole('button', { name: 'Permanent Delete' }).click()
    await expect(lecturer.getByText('Unused Fictional')).toHaveCount(0)
    await lecturer.goto('/import-students')
    await lecturer.getByRole('combobox', { name: 'Group', exact: true }).selectOption(group.id)
    await lecturer.getByRole('button', { name: 'Import CSV' }).click()
    await lecturer.getByLabel('Roster CSV').setInputFiles({
      name: 'fictional.csv', mimeType: 'text/csv',
      buffer: Buffer.from('first_name,last_name\\nAmina,Fictional\\nDelta,Fictional\\nDelta,Fictional\\n'.replaceAll('\\n', '\n')),
    })
    await lecturer.getByRole('button', { name: 'Preview import' }).click()
    await expect(lecturer.getByRole('heading', { name: 'CSV import preview' })).toBeVisible()
    await shot(lecturer, 'lecturer-csv-preview')
  } finally {
    await Promise.all([staff.close(), mobile.close(), guest.close()])
  }
})

test('lecturer chooses how points and ranking work while student authorization stays intact', async ({ browser }, testInfo) => {
  const staff = await browser.newContext()
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', isMobile: true, hasTouch: true })
  const other = await browser.newContext({ reducedMotion: 'reduce' })
  const host = await staff.newPage()
  const phone = await mobile.newPage()
  const peer = await other.newPage()
  const sockets: Socket[] = []
  const title = 'Knowledge and speed'
  try {
    await write(staff.request, '/login', { email: 'teacher@test.invalid', password: lecturerPassword })
    const course = (await read<Dashboard>(staff.request, '/dashboard')).courses[0]
    const group = await write<{ id: string }>(staff.request, '/groups', { course_id: course.id, name: 'Ranking comparison group', color: '#6356b7' })
    const students = await write<{ id: string; code: string }[]>(staff.request, '/students/import', {
      group_id: group.id, students: [{ first_name: 'Fast', last_name: 'Player' }, { first_name: 'Accurate', last_name: 'Player' }],
    })
    await host.goto('/quizzes/new?course=' + course.id + '&group=' + group.id)
    await host.getByLabel('Quiz title').fill(title)
    const accuracyOption = host.getByRole('radio', { name: /Accuracy First/ })
    const speedOption = host.getByRole('radio', { name: /Speed Based/ })
    const preview = host.getByRole('list', { name: 'Example standings' })
    await expect(accuracyOption).toBeChecked()
    await expect(preview.getByRole('listitem').first()).toContainText('Student B')
    await host.locator('.ranking-selector').screenshot({ path: testInfo.outputPath('ranking-mode-selector.png') })
    await speedOption.check()
    await expect(preview.getByRole('listitem').first()).toContainText('Student A')
    await accuracyOption.check()
    await host.getByRole('button', { name: 'Create draft' }).click()
    await expect(host).toHaveURL(/quizzes\/[^/]+\/edit/)
    const quiz = host.url().match(/quizzes\/([^/]+)\/edit/)![1]
    const questions: Question[] = [2000, 500, 500].map((points, index) => ({
      id: 'rank-demo-' + index, text: 'Ranking question ' + (index + 1),
      type: 'single', mode: 'accuracy', points, seconds: 30, shuffle: true, code: '', explanation: '',
      answers: [{ id: 'right', text: 'Right choice', correct: true }, { id: 'wrong', text: 'Wrong choice', correct: false }],
    }))
    expect((await read<{ rankingMode: string }>(staff.request, '/quizzes/' + quiz)).rankingMode).toBe('accuracy')
    const writeQuiz = (rankingMode?: 'accuracy' | 'speed') => write(staff.request, '/quizzes/' + quiz, {
      title, course_id: course.id, questions, rankingMode,
    }, 'PUT')
    await writeQuiz()
    await write(staff.request, '/quizzes/' + quiz + '/publish', { published: true }, 'PATCH')
    const scoreByMode = []
    for (const mode of ['accuracy', 'speed'] as const) {
      await host.goto('/quizzes/' + quiz + '/edit?group=' + group.id)
      if (mode === 'accuracy') {
        await host.getByRole('button', { name: 'Quiz details' }).click()
        await speedOption.check()
        await expect.poll(async () => (await read<{ rankingMode: string }>(staff.request, '/quizzes/' + quiz)).rankingMode).toBe('speed')
        await accuracyOption.check()
        await expect.poll(async () => (await read<{ rankingMode: string }>(staff.request, '/quizzes/' + quiz)).rankingMode).toBe('accuracy')
        await host.getByRole('button', { name: 'Done', exact: true }).click()
      }
      await host.getByRole('button', { name: 'Host live', exact: true }).click()
      const modal = host.getByRole('dialog', { name: 'Host a live quiz' })
      await expect(modal.getByRole('radio', { name: /Accuracy First/ })).toBeChecked()
      if (mode === 'speed') await modal.getByRole('radio', { name: /Speed Based/ }).check()
      await modal.getByRole('button', { name: 'Create private room' }).click()
      await expect(host).toHaveURL(/\/host\/[a-f0-9-]+$/)
      const room = host.url().split('/').at(-1)!
      const pin = (await host.getByTestId('room-pin').textContent())!
      const label = mode === 'accuracy' ? 'Accuracy First' : 'Speed Based'
      await expect(host.locator('.lobby .ranking-mode-badge')).toHaveText(label)
      await Promise.all([joinVerifiedStudent(phone, pin, students[0].code), joinVerifiedStudent(peer, pin, students[1].code)])
      const client = await observeSocket(mobile, room)
      const companion = await observeSocket(other, room)
      sockets.push(client, companion)
      for (const socket of [client, companion]) {
        const connected = new Promise<void>((resolve, reject) => {
          socket.once('connect', resolve)
          socket.once('connect_error', reject)
        })
        socket.connect()
        await connected
      }
      await expectSocketError(await observeSocket(mobile, room, 'host'), /unauthorized/i)
      expect(await mobile.request.post(origin + '/api/games/' + room + '/action', {
        headers, data: { action: 'ranking-mode', rankingMode: 'speed' },
      }).then((response) => response.status())).toBe(401)
      await write(staff.request, '/games/' + room + '/action', { action: 'start' })
      expect(await staff.request.post(origin + '/api/games/' + room + '/action', {
        headers, data: { action: 'ranking-mode', rankingMode: mode === 'speed' ? 'accuracy' : 'speed' },
      }).then((response) => response.status())).toBe(422)
      if (mode === 'accuracy') await writeQuiz('speed')
      for (const [index, question] of questions.entries()) {
        await expect(host.getByText(question.text, { exact: true })).toBeVisible()
        await expect(phone.getByRole('button', { name: /Right choice/ })).toBeVisible()
        const sent = await Promise.all([client, companion].map((socket, player) =>
          socket.timeout(4000).emitWithAck('room:answer', { question: question.id, selected: [player === Number(index > 0) ? 'right' : 'wrong'] })))
        expect(sent).toEqual([{ ok: true }, { ok: true }])
        const checkReveal = mode === 'accuracy' && index === 1
        if (checkReveal) {
          await phone.getByRole('combobox', { name: 'Appearance' }).selectOption('dark')
          await expect(phone.getByRole('status').filter({ hasText: 'Answer locked' })).toBeVisible()
          await expect(phone.locator('[data-answer-result]')).toHaveCount(0)
        }
        await write(staff.request, '/games/' + room + '/action', { action: 'reveal' })
        if (checkReveal) {
          const wrong = phone.locator('[data-answer-result="incorrect"]')
          const correct = phone.locator('[data-answer-result="correct"]')
          await expect(wrong).toContainText('Wrong choice')
          await expect(wrong).toContainText('Your answer · Incorrect')
          await expect(wrong.locator('.answer-indicator svg.lucide-x')).toBeVisible()
          await expect(correct).toContainText('Right choice')
          await expect(correct).toContainText('Correct answer')
          await expect(peer.locator('[data-answer-result="correct"]')).toContainText('Your answer · Correct')
          await expect(phone.getByRole('status').filter({ hasText: 'Your answer was incorrect.' })).toBeVisible()
          await expect(host.locator('[data-answer-result]')).toHaveCount(0)
          await expectNoOverflow(phone)
          await phone.locator('.question-scene').screenshot({ path: testInfo.outputPath('answer-reveal-mobile.png'), animations: 'disabled' })
        }
        await write(staff.request, '/games/' + room + '/action', { action: 'next' })
        await expect(host.locator('.round-board .ranking-mode-badge')).toHaveText(label)
        if (index === questions.length - 1) {
          const winner = mode === 'accuracy' ? 'Accurate Player' : 'Fast Player'
          await expect(host.locator('.round-row').first()).toContainText(winner)
          await expect(host.locator('.round-row .rank-score strong')).toHaveText(['2,000', '1,000'])
          await host.screenshot({ path: testInfo.outputPath(mode + '-leaderboard.png'), fullPage: true, animations: 'disabled' })
          await phone.reload()
          await expect(phone.locator('.round-row').first()).toContainText(winner)
          await expect(phone.locator('.round-row .rank-score strong')).toHaveText(['2,000', '1,000'])
          await expectNoOverflow(phone)
          await phone.screenshot({ path: testInfo.outputPath(mode + '-leaderboard-mobile.png'), fullPage: true, animations: 'disabled' })
        }
        await write(staff.request, '/games/' + room + '/action', { action: 'next' })
      }
      const summary = await read<SessionReport>(staff.request, '/reports/' + room)
      expect(summary.session.rankingMode).toBe(mode)
      await expect(host.locator('.podium-1')).toContainText(summary.rankings[0].name)
      scoreByMode.push(Object.fromEntries(summary.rankings.map((row) => [row.name, row.score])))
      const own = await read<{ rank: number; rankingMode: string }>(mobile.request, '/player/' + room + '/results')
      expect(own).toMatchObject({ rankingMode: mode, rank: mode === 'speed' ? 1 : 2 })
      const csv = await staff.request.get(origin + '/api/reports/' + room + '.csv')
      expect(await csv.text()).toContain(label)
      if (mode === 'accuracy') await writeQuiz('accuracy')
      client.close()
      companion.close()
    }
    expect(scoreByMode).toEqual([{ 'Accurate Player': 2000, 'Fast Player': 1000 }, { 'Fast Player': 2000, 'Accurate Player': 1000 }])
    const points = await read<Leader[]>(staff.request, '/groups/' + group.id + '/leaderboard')
    const academic = await read<Leader[]>(staff.request, '/groups/' + group.id + '/leaderboard?metric=accuracy')
    expect(points[0]).toMatchObject({ name: 'Accurate Player', score: 2000, played: 1 })
    expect(academic[0]).toMatchObject({ name: 'Accurate Player', correct: 2, questions: 3, played: 1 })
    await host.goto('/leaderboards/' + group.id)
    await host.getByRole('button', { name: 'Accuracy Leaderboard', exact: true }).click()
    await expect(host.getByRole('table').getByRole('row').nth(1)).toContainText('Accurate Player')
    await host.screenshot({ path: testInfo.outputPath('official-accuracy-board.png'), fullPage: true, animations: 'disabled' })
  } finally {
    for (const socket of sockets) socket.close()
    await Promise.all([staff.close(), mobile.close(), other.close()])
  }
})


test('Guest Workspace animates accessibly and isolates anonymous quiz and room activity', async ({ browser, playwright }, testInfo) => {
  const host = await browser.newContext()
  const visitor = await browser.newContext({ viewport: { width: 1440, height: 950 } })
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', isMobile: true, hasTouch: true })
  const desktop = await visitor.newPage()
  const mobile = await phone.newPage()
  const staffPage = await host.newPage()
  const independent: APIRequestContext[] = []
  const c = { email: 'teacher@test.invalid', password: lecturerPassword }
  const status = async (context: BrowserContext, path: string, data?: unknown, method = 'POST') =>
    (await context.request.fetch(origin + '/api' + path, { method, headers, data })).status()
  const screenshot = async (page: Page, name: string) => {
    await expectNoOverflow(page)
    await page.screenshot({ path: testInfo.outputPath(name + '.png'), fullPage: true })
  }
  try {
    await write(host.request, '/login', c)
    const course = (await read<Dashboard>(host.request, '/dashboard')).courses[0]
    const group = await write<{ id: string }>(host.request, '/groups', { course_id: course.id, name: 'Guest fictional class', color: '#6356b7' })
    const roster = await write<{ id: string }>(host.request, '/students', { first_name: 'Example', last_name: 'Player', group_id: group.id })
    const data = { course_id: course.id }
    const questions: Question[] = ['easy', 'medium'].map((difficulty, i) => ({
      id: 'guest-q-' + i, text: 'Guest fixture question ' + (i + 1), type: 'single', seconds: 90, points: 1000,
      mode: 'accuracy', code: '', explanation: 'Fictional explanation', shuffle: true, topic: 'Logic', difficulty: difficulty as 'easy' | 'medium',
      answers: [{ id: 'right', text: 'Right choice', correct: true }, { id: 'wrong', text: 'Wrong choice', correct: false }],
    }))
    const media = await host.request.post(origin + '/api/upload', { headers: { ...headers, 'Content-Type': 'image/gif' }, data: animatedFixture })
    expect(media.ok()).toBe(true)
    const { url: image } = await media.json() as { url: string }
    questions[1] = { ...questions[1], image, imageAlt: 'Guest fixture animation' }
    const title = 'Fictional guest quiz'
    const { id: quiz } = await write<{ id: string }>(host.request, '/quizzes', { ...data, title, description: 'Logic practice', questions })
    const hidden = await write<{ id: string }>(host.request, '/quizzes', { ...data, title: 'Restricted fictional quiz', questions })
    for (const quizId of [quiz, hidden.id])
      await write(host.request, '/quizzes/' + quizId + '/publish', { published: true }, 'PATCH')
    const assignment = await write<{ id: string }>(host.request, '/quizzes/' + quiz + '/assign', { group_id: group.id, name: 'Guest fixture' })
    const restricted = await write<{ id: string; pin: string }>(host.request, '/games', { assignment_id: assignment.id, ranked: true })
    const leaderboardUrl = '/groups/' + group.id + '/leaderboard'
    const leaderboardBefore = await read(host.request, leaderboardUrl)
    const accuracyBefore = await read(host.request, leaderboardUrl + '?metric=accuracy')
    const academicBefore = await read(host.request, '/students/' + roster.id)
    await desktop.goto('/')
    await expect(desktop.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await screenshot(desktop, 'guest-landing-desktop')
    await desktop.getByRole('button', { name: 'Continue as Guest' }).click()
    await expect(desktop.getByRole('heading', { name: 'Challenge your mind' })).toBeVisible()
    await desktop.bringToFront()
    await desktop.getByRole('combobox', { name: 'Appearance' }).selectOption('dark')
    const hero = desktop.locator('.guest-hero')
    const getFrame = () => hero.locator('canvas').evaluate((element: HTMLCanvasElement) => element.toDataURL())
    await expect(hero).toHaveAttribute('data-aurora-running', 'true')
    const original = await getFrame()
    await expect.poll(async () => (await getFrame()) === original).toBe(false)
    await desktop.getByRole('button', { name: 'Pause Aurora' }).click()
    await expect(hero).toHaveAttribute('data-aurora-running', 'false')
    const paused = await getFrame()
    await desktop.waitForTimeout(160)
    expect(await getFrame() === paused).toBe(true)
    await desktop.getByRole('button', { name: 'Play Aurora' }).click()
    await expect(hero).toHaveAttribute('data-aurora-running', 'true')
    await desktop.evaluate(() => {
      const footer = document.querySelector('footer')!
      footer.style.marginTop = '120vh'
      footer.scrollIntoView()
    })
    await expect(hero).toHaveAttribute('data-aurora-running', 'false')
    await desktop.evaluate(() => { document.querySelector('footer')!.style.marginTop = ''; window.scrollTo(0, 0) })
    await expect(hero).toHaveAttribute('data-aurora-running', 'true')
    await screenshot(desktop, 'guest-workspace-dark-desktop')

    await mobile.goto('/student')
    await expect(mobile.getByRole('heading', { name: 'Student sign in' })).toBeVisible()
    const password = mobile.getByLabel('Password', { exact: true })
    await mobile.getByRole('button', { name: 'Show password' }).click()
    await expect(password).toHaveAttribute('type', 'text')
    await mobile.getByRole('button', { name: 'Hide password' }).click()
    await expect(password).toHaveAttribute('type', 'password')
    await screenshot(mobile, 'guest-student-entry-mobile')
    await mobile.getByRole('link', { name: 'Create a student account', exact:true }).click()
    await expect(mobile.getByRole('heading', { name: 'Create your student account' })).toBeVisible()
    await expect(mobile.getByLabel('Invitation code')).toHaveCount(0)
    await screenshot(mobile, 'guest-student-registration-mobile')
    await mobile.goto('/student')
    await mobile.getByRole('button', { name: 'Continue as Guest' }).click()
    await expect(mobile.locator('.guest-hero')).toHaveAttribute('data-aurora-running', 'false')
    await mobile.getByRole('combobox', { name: 'Appearance' }).selectOption('light')
    await mobile.getByRole('combobox', { name: 'Language' }).selectOption('hy')
    await expect(mobile.getByRole('heading', { name: 'Փորձի՛ր գիտելիքներդ' })).toBeVisible()
    await screenshot(mobile, 'guest-workspace-light-hy-mobile')
    for (const width of [320, 390, 768, 1024, 1440, 1920]) {
      await mobile.setViewportSize({ width, height: 900 })
      await expectNoOverflow(mobile)
    }
    await mobile.setViewportSize({ width: 390, height: 844 })
    await mobile.getByRole('combobox', { name: 'Լեզու' }).selectOption('en')
    await mobile.getByRole('link', { name: /^Play Solo/ }).click()
    await expect(mobile.getByRole('heading', { name: 'No public quizzes yet' })).toBeVisible()
    await staffPage.goto('/practice-permissions')
    await staffPage.getByRole('combobox', { name: 'Quiz', exact: true }).selectOption(quiz, { timeout: 5000 })
    await staffPage.getByRole('button', { name: 'Allow Guest Mode access' }).click()
    await expect(staffPage.getByRole('button', { name: 'Allow Guest Mode access' })).toBeDisabled()
    await mobile.reload()
    await expect(mobile.getByRole('heading', { name: title })).toBeVisible()
    expect((await read<GuestCatalog>(phone.request, '/guest/library')).quizzes.map((q) => q.id)).toContain(quiz)
    expect((await read<GuestCatalog>(phone.request, '/guest/library')).quizzes.map((q) => q.id)).not.toContain(hidden.id)
    await expect(mobile.getByRole('heading', { name: 'Restricted fictional quiz' })).toHaveCount(0)
    await mobile.getByLabel('Topic').selectOption('Logic')
    await mobile.getByLabel('Difficulty').selectOption('medium')
    await screenshot(mobile, 'guest-library-mobile')
    await mobile.getByRole('link', { name: new RegExp(title) }).click()
    await mobile.getByRole('radio', { name: /Neural Challenge/ }).check()
    await screenshot(mobile, 'guest-solo-setup-mobile')
    await mobile.getByRole('button', { name: 'Start solo quiz' }).click()
    await expect(mobile.getByText('Guest fixture question 1')).toBeVisible()
    const play = new URL(mobile.url()).pathname
    const roomId = new URL(mobile.url()).pathname.split('/').at(-1)!
    const current = await read<GuestState>(phone.request, '/guest/solo/' + roomId)
    expect(current.reveal).toBeUndefined()
    expect(current.question?.answers.every((answer) => !('correct' in answer))).toBe(true)
    expect(await status(visitor, '/guest/solo/' + roomId, undefined, 'GET')).toBe(404)
    expect(await status(phone, '/guest/solo/' + roomId + '/review', undefined, 'GET')).toBe(403)
    expect((await phone.request.get(origin + image + '?guest=' + roomId)).status()).toBe(404)
    await mobile.getByRole('button', { name: 'Wrong choice' }).click()
    await expect(mobile.locator('.universe-answer.wrong')).toContainText('Wrong choice')
    await expect(mobile.locator('.universe-answer.correct')).toContainText('Right choice')
    await screenshot(mobile, 'guest-answer-reveal-mobile')
    await mobile.getByRole('button', { name: 'Next question' }).click()
    await expect(mobile.getByRole('img', { name: 'Guest fixture animation' })).toBeVisible()
    expect((await phone.request.get(origin + image + '?guest=' + roomId)).status()).toBe(200)
    expect((await visitor.request.get(origin + image + '?guest=' + roomId)).status()).toBe(404)
    await mobile.getByRole('button', { name: 'Right choice' }).click()
    await mobile.getByRole('button', { name: 'See results' }).click()
    await expect(mobile.getByRole('heading', { name: 'Practice complete' })).toBeVisible()
    await expect(mobile.getByText('50%', { exact: true })).toBeVisible()
    await mobile.getByRole('button', { name: 'Review answers' }).click()
    await expect(mobile.getByRole('heading', { name: 'Review answers' })).toBeVisible()
    await screenshot(mobile, 'guest-results-mobile')
    await mobile.getByRole('button', { name: 'Play Again' }).click()
    await mobile.waitForURL((url) => url.pathname.startsWith('/guest/solo/') && url.pathname !== play)
    await expect(mobile.getByRole('heading', { name: 'Guest fixture question 1' })).toBeVisible()

    await mobile.goto('/guest')
    await mobile.getByRole('navigation', { name: 'Guest navigation' }).getByRole('link', { name: 'Join Friends' }).click()
    await expect(mobile).toHaveURL(/\/join\?guest=1$/)
    await expect(mobile.getByRole('heading', { name: 'Enter the arena.' })).toBeVisible()
    await mobile.goto('/guest')
    await mobile.getByRole('link', { name: /^Join Friends Enter a PIN/ }).click()
    await expect(mobile).toHaveURL(/\/join\?guest=1$/)
    await mobile.goto('/guest/join?pin=' + restricted.pin)
    await expect(mobile).toHaveURL(new RegExp('/join\\?pin=' + restricted.pin + '&guest=1$'))
    await expect(mobile.getByRole('textbox', { name: 'Game PIN' })).toHaveValue(restricted.pin)
    await mobile.getByLabel('Nickname').fill('Example Player')
    await mobile.getByRole('button', { name: 'Enter Arena' }).click()
    await expect(mobile.getByText('This room requires an authorized student account.')).toBeVisible()
    await screenshot(mobile, 'guest-restricted-mobile')
    expect(await status(phone, '/join', { pin: restricted.pin, nickname: 'Example Player' })).toBe(403)
    expect(await status(phone, '/games', { assignment_id: assignment.id })).toBe(401)
    expect(await status(phone, '/games/' + restricted.id + '/action', { action: 'start' })).toBe(401)
    for (const path of ['/dashboard', '/question-bank', '/guest-permissions', '/student/home', '/student/library', '/student/leaderboard/' + group.id])
      expect(await status(phone, path, undefined, 'GET')).toBe(401)
    expect(await status(phone, '/student/practice', { quiz, group: group.id, kind: 'private', mode: 'classic' })).toBe(401)
    const friends = await write<{ id: string; pin: string }>(host.request, '/games', { assignment_id: assignment.id, ranked: false, guests: true })
    await staffPage.goto('/host/' + friends.id)
    await expect(staffPage.locator('a.guest-invite-link')).toHaveAttribute('href', lanOrigin + '/join?pin=' + friends.pin + '&guest=1')
    await phone.clearCookies({ name: 'qa_guest' })
    await mobile.goto('/join?pin=' + friends.pin + '&guest=1')
    await expect(mobile.getByRole('textbox', { name: 'Game PIN' })).toHaveValue(friends.pin)
    await mobile.getByLabel('Nickname').fill('Example Player')
    await mobile.getByRole('button', { name: 'Enter Arena' }).click()
    await expect(mobile.getByRole('heading', { name: 'Waiting for the lecturer' })).toBeVisible()
    expect((await phone.cookies(origin)).every((cookie) => !cookie.name.startsWith('qa_p_'))).toBe(true)
    expect(await status(phone, '/player/' + friends.id + '/leaderboard', undefined, 'GET')).toBe(403)
    await expectSocketError(await observeSocket(phone, friends.id, 'host'), /unauthorized/i)
    const socket = await observeSocket(phone, friends.id)
    try {
      const ready = new Promise<void>((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject) })
      socket.connect()
      await ready
      await write(host.request, '/games/' + friends.id + '/action', { action: 'start' })
      await expect(mobile.getByText(questions[0].text, { exact: true })).toBeVisible()
      expect(await socket.timeout(4500).emitWithAck('room:answer', { question: questions[0].id, selected: ['right'] })).toEqual({ ok: true })
      await write(host.request, '/games/' + friends.id + '/action', { action: 'finish' })
      const report = await read<SessionReport>(host.request, '/reports/' + friends.id)
      expect(report).toMatchObject({ retainedAnswers: false, answers: [], rankings: [] })
      expect(await read(phone.request, '/player/' + friends.id + '/results')).toMatchObject({ score: 1000 })
      expect((await phone.request.delete(origin + '/api/guest/session', { headers })).status()).toBe(204)
      await expectSocketError(await observeSocket(phone, friends.id), /unauthorized/i)
    } finally { socket.close() }
    expect(await read(host.request, leaderboardUrl)).toEqual(leaderboardBefore)
    expect(await read(host.request, leaderboardUrl + '?metric=accuracy')).toEqual(accuracyBefore)
    expect(await read(host.request, '/students/' + roster.id)).toEqual(academicBefore)

    independent.push(...await Promise.all(Array.from({ length: 12 }, () => playwright.request.newContext({ baseURL: origin }))))
    const entries = await Promise.all(independent.map((request) => write<{ active: boolean }>(request, '/guest/session', {})))
    expect(entries.every((entry) => entry.active)).toBe(true)
    const guestRuns = await Promise.all(independent.map((request) => write<GuestState>(request, '/guest/solo', { quiz, mode: 'classic' })))
    expect(new Set(guestRuns.map((state) => state.id)).size).toBe(independent.length)
    expect((await independent[0].get('/api/guest/solo/' + guestRuns[1].id)).status()).toBe(404)
    const batch = await Promise.all(Array.from({ length: 121 }, () => independent[0].get('/api/guest/library')))
    expect(batch.some((response) => response.status() === 429)).toBe(true)
  } finally {
    await Promise.all(independent.map((request) => request.dispose()))
    await Promise.all([host.close(), visitor.close(), phone.close()])
  }
})


test('Neural Digital Arena keeps join input, motion and room admission in sync', async ({ browser }, testInfo) => {
  const staff = await browser.newContext()
  const desktopContext = await browser.newContext({ viewport: { width: 1440, height: 950 } })
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
  const desktop = await desktopContext.newPage()
  const mobile = await phone.newPage()
  const screenshot = async (page: Page, name: string) => {
    await expectNoOverflow(page)
    await page.screenshot({ path: testInfo.outputPath(name + '.png'), fullPage: true })
  }
  try {
    await desktop.addInitScript(() => {
      const target = window as Window & { arenaDraws?: number }
      target.arenaDraws = 0
      const clear = CanvasRenderingContext2D.prototype.clearRect
      CanvasRenderingContext2D.prototype.clearRect = function (x, y, width, height) {
        if (this.canvas.classList.contains('neural-arena-waves')) target.arenaDraws = (target.arenaDraws ?? 0) + 1
        clear.call(this, x, y, width, height)
      }
    })
    await desktop.goto('/join')
    await desktop.bringToFront()
    const stage = desktop.locator('.neural-stage')
    const pin = desktop.getByRole('textbox', { name: 'Game PIN' })
    const enter = desktop.getByRole('button', { name: 'Enter Arena' })
    const reads = () => desktop.evaluate(() => (window as Window & { arenaDraws?: number }).arenaDraws ?? 0)
    await expect(desktop.getByRole('heading', { name: 'Enter the arena.' })).toBeVisible()
    await expect(stage).toHaveAttribute('data-aurora-running', 'true')
    const original = await reads()
    await expect.poll(reads).toBeGreaterThan(original)
    await expect(desktop.locator('.neural-trace').first()).toHaveCSS('animation-play-state', 'running')
    await desktop.getByRole('combobox', { name: 'Appearance' }).selectOption('dark')
    await desktop.getByRole('combobox', { name: 'Language' }).selectOption('en')
    await screenshot(desktop, 'neural-arena-desktop-dark')
    await desktop.getByRole('button', { name: 'Pause animation' }).click()
    await expect(stage).toHaveAttribute('data-aurora-running', 'false')
    await expect(desktop.locator('.neural-trace').first()).toHaveCSS('animation-play-state', 'paused')
    const paused = await reads()
    await desktop.waitForTimeout(160)
    expect(await reads()).toBe(paused)
    await desktop.getByRole('button', { name: 'Resume animation' }).click()
    await expect.poll(reads).toBeGreaterThan(paused)
    await desktop.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect(stage).toHaveAttribute('data-aurora-running', 'false')
    const hidden = await reads()
    await desktop.waitForTimeout(160)
    expect(await reads()).toBe(hidden)
    await desktop.evaluate(() => {
      Reflect.deleteProperty(document, 'hidden')
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect(stage).toHaveAttribute('data-aurora-running', 'true')
    await desktop.evaluate(() => {
      const space = document.createElement('div')
      space.id = 'arena-scroll-fixture'
      space.style.height = '150vh'
      document.body.append(space)
      window.scrollTo(0, document.body.scrollHeight)
    })
    await expect(stage).toHaveAttribute('data-aurora-running', 'false')
    await desktop.evaluate(() => { document.getElementById('arena-scroll-fixture')?.remove(); window.scrollTo(0, 0) })
    await expect(stage).toHaveAttribute('data-aurora-running', 'true')
    await expect.poll(reads).toBeGreaterThan(hidden)

    await desktop.getByRole('combobox', { name: 'Appearance' }).selectOption('light')
    await screenshot(desktop, 'neural-arena-desktop-light')
    await pin.focus()
    await expect(pin).toHaveAttribute('inputmode', 'numeric')
    await expect(desktop.locator('.neural-pin-cell[data-caret=true]')).toHaveCount(1)
    await screenshot(desktop, 'neural-arena-pin-focused')
    await expect(desktop.locator('.neural-pin-cell')).toHaveCount(6)
    await enter.click()
    await expect(desktop.getByRole('alert')).toContainText('Enter all six digits')
    await pin.fill('12')
    await enter.click()
    await expect(desktop.getByRole('alert')).toContainText('Enter all six digits')
    await pin.fill('0a012b3')
    await expect(pin).toHaveValue('00123')
    await pin.press('Home')
    await pin.press('ArrowRight')
    expect(await pin.evaluate((field: HTMLInputElement) => field.selectionStart)).toBe(1)
    await pin.press('Delete')
    await expect(pin).toHaveValue('0123')
    await pin.press('End')
    await pin.press('Backspace')
    await expect(pin).toHaveValue('012')
    await pin.evaluate((field) => {
      const data = new DataTransfer()
      data.setData('text/plain', '000 123')
      field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    await expect(pin).toHaveValue('000123')
    await expect(desktop.locator('.neural-pin-cell[data-filled=true]')).toHaveCount(6)
    await screenshot(desktop, 'neural-arena-pin-complete')
    await enter.click()
    await expect(desktop.getByRole('alert')).toHaveText('Choose a nickname to join.')
    await desktop.getByLabel('Nickname').fill('Preview Rival')
    await enter.click()
    await expect(desktop.getByRole('alert')).toHaveText('This PIN is unavailable or the game has ended.')
    await expect(pin).toHaveValue('000123')
    await expect(desktop.locator('.neural-arrival')).toHaveCount(0)
    await screenshot(desktop, 'neural-arena-invalid-pin')
    const student = desktop.getByRole('link', { name: /^Student Account/ })
    await expect(student).toHaveAttribute('href', '/student?livePin=000123')
    await student.click()
    await expect(desktop.getByRole('heading', { name: 'Student sign in' })).toBeVisible()
    const unmounted = await reads()
    await desktop.waitForTimeout(150)
    expect(await reads()).toBe(unmounted)
    await screenshot(desktop, 'neural-arena-student-access')

    await desktop.goto('/join')
    await desktop.getByRole('button', { name: 'Continue as Guest' }).click()
    await expect(desktop.getByRole('heading', { name: 'Challenge your mind' })).toBeVisible()
    await expect(desktop.locator('.guest-constellation')).toBeAttached()
    await screenshot(desktop, 'neural-guest-workspace')
    await desktop.getByRole('navigation', { name: 'Guest navigation' }).getByRole('link', { name: 'Join Friends' }).click()
    await expect(desktop.getByRole('heading', { name: 'Enter the arena.' })).toBeVisible()
    await desktop.goto('/guest')
    await desktop.getByRole('button', { name: 'Leave Guest Mode' }).click()
    await desktop.waitForURL('/')
    await desktop.goto('/join')

    for (const language of ['en', 'hy']) {
      await desktop.getByRole('combobox', { name: /^(Language|Լեզու)$/ }).selectOption(language)
      for (const width of [320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440, 1920]) {
        await desktop.setViewportSize({ width, height: 850 })
        await expectNoOverflow(desktop)
        const bounds = await desktop.locator('.neural-pin-cell').evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().toJSON()))
        expect(bounds.length).toBe(6)
        expect(bounds.every((box) => box.width >= 32 && box.left >= 0 && box.right <= width + 1)).toBe(true)
        const navOverlap = await desktop.locator('.neural-header').evaluate((header) => {
          const elements = [...header.children].map((child) => child.getBoundingClientRect())
          return elements.some((element, i) => elements.slice(i + 1).some((other) =>
            Math.min(element.right, other.right) - Math.max(element.left, other.left) > 1 &&
            Math.min(element.bottom, other.bottom) - Math.max(element.top, other.top) > 1))
        })
        expect(navOverlap).toBe(false)
      }
      if (language === 'hy') {
        await desktop.setViewportSize({ width: 375, height: 844 })
        await screenshot(desktop, 'neural-arena-hy-light')
      }
    }

    await write(staff.request, '/login', { email: 'teacher@test.invalid', password: lecturerPassword })
    const course = (await read<Dashboard>(staff.request, '/dashboard')).courses[0]
    const group = await write<{ id: string }>(staff.request, '/groups', { course_id: course.id, name: 'Fictional arena group', color: '#6356b7' })
    const question: Question = {
      id: 'arena-preview-1', text: 'Choose one', type: 'single', seconds: 30, points: 1000, mode: 'accuracy',
      shuffle: true, code: '', explanation: '', answers: [{ id: 'one', text: 'One', correct: true }, { id: 'two', text: 'Two', correct: false }],
    }
    const quiz = await write<{ id: string }>(staff.request, '/quizzes', { course_id: course.id, title: 'Fictional arena quiz', questions: [question] })
    await write(staff.request, '/quizzes/' + quiz.id + '/publish', { published: true }, 'PATCH')
    const assignment = await write<{ id: string }>(staff.request, '/quizzes/' + quiz.id + '/assign', { group_id: group.id, name: 'Fixture' })
    const room = await write<{ id: string; pin: string }>(staff.request, '/games', { assignment_id: assignment.id })
    await mobile.goto('/join?pin=' + room.pin)
    await expect(mobile.locator('.neural-stage')).toHaveAttribute('data-aurora-running', 'false')
    await expect(mobile.getByRole('button', { name: 'Pause animation' })).toHaveCount(0)
    const mobilePin = mobile.getByRole('textbox', { name: 'Game PIN' })
    await expect(mobilePin).toHaveValue(room.pin)
    await mobile.getByRole('combobox', { name: 'Appearance' }).selectOption('dark')
    await screenshot(mobile, 'neural-arena-mobile-dark')
    await mobile.getByRole('combobox', { name: 'Appearance' }).selectOption('light')
    await screenshot(mobile, 'neural-arena-mobile-light')
    await mobile.setViewportSize({ width: 390, height: 530 })
    await mobilePin.focus()
    await expect(mobilePin).toBeFocused()
    await mobile.getByLabel('Nickname').fill('Mobile Rival')
    await mobile.getByRole('button', { name: 'Choose your character' }).tap()
    const modal = mobile.getByRole('dialog', { name: 'Choose your character' })
    await expect(modal).toBeVisible()
    await modal.getByRole('button', { name: 'Penguin', exact: true }).tap()
    await expect(modal.getByRole('button', { name: 'Penguin', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await screenshot(mobile, 'neural-arena-mobile-character-sheet')
    await modal.getByRole('button', { name: 'Done', exact: true }).tap()
    await expect(mobile.getByRole('button', { name: 'Choose your character' })).toBeFocused()
    await mobile.getByRole('button', { name: 'Choose your character' }).click()
    await mobile.keyboard.press('Escape')
    await expect(modal).toHaveCount(0)
    await expect(mobile.getByRole('button', { name: 'Choose your character' })).toBeFocused()
    await mobile.setViewportSize({ width: 844, height: 390 })
    await expectNoOverflow(mobile)
    await mobile.setViewportSize({ width: 390, height: 844 })

    await mobile.route('**/api/join', (route) => route.abort('internetdisconnected'), { times: 1 })
    await mobile.getByRole('button', { name: 'Enter Arena' }).click()
    await expect(mobile.getByRole('alert')).toBeVisible()
    await expect(mobile.getByRole('button', { name: 'Enter Arena' })).toBeEnabled()
    await expect(mobilePin).toHaveValue(room.pin)

    let requests = 0
    let allowJoin!: () => void
    const wait = new Promise<void>((resolve) => { allowJoin = resolve })
    const joinRoute = '**/api/join'
    await mobile.route(joinRoute, async (route) => { requests++; await wait; await route.continue() })
    await mobile.getByRole('button', { name: 'Enter Arena' }).click()
    await expect(mobile.getByRole('button', { name: 'Connecting…' })).toBeDisabled()
    await expect(mobile.locator('.neural-arrival')).toHaveCount(0)
    await mobile.getByLabel('Nickname').press('Enter')
    await screenshot(mobile, 'neural-arena-connecting')
    expect(requests).toBe(1)
    allowJoin()
    await mobile.waitForURL('/play/' + room.id)
    await expect(mobile.getByRole('heading', { name: 'Waiting for the lecturer' })).toBeVisible()
    await expect(mobile.locator('.neural-arrival')).toBeHidden()
    await expect(mobile.locator('.player-welcome img')).toHaveAttribute('src', '/assets/emoji/6.png')
    await screenshot(mobile, 'neural-arena-mobile-lobby')
    await mobile.reload()
    await expect(mobile.getByRole('heading', { name: 'Waiting for the lecturer' })).toBeVisible()
    await expect(mobile.locator('.player-welcome img')).toHaveAttribute('src', '/assets/emoji/6.png')

    await desktop.goto('/join?pin=' + room.pin)
    await desktop.getByRole('combobox', { name: 'Լեզու' }).selectOption('en')
    await desktop.getByLabel('Nickname').fill('Desktop Rival')
    await desktop.getByRole('button', { name: 'Enter Arena' }).click()
    await desktop.waitForURL('/play/' + room.id)
    await expect(desktop.locator('.neural-arrival')).toBeAttached()
    await desktop.screenshot({ path: testInfo.outputPath('neural-arena-arrival.png') })
    await expect(desktop.getByRole('heading', { name: 'Waiting for the lecturer' })).toBeVisible()
    await expect(desktop.locator('.neural-arrival')).toBeHidden()
  } finally {
    await Promise.all([staff.close(), desktopContext.close(), phone.close()])
  }
})


test('publishes a frozen quiz and manages classroom, student and guest access atomically', async ({ browser }, testInfo) => {
  const staff = await browser.newContext()
  const student = await browser.newContext()
  const outsider = await browser.newContext()
  const otherStaff = await browser.newContext()
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const host = await staff.newPage()
  const visitor = await guest.newPage()
  const practice = await student.newPage()
  const status = async (context: BrowserContext, path: string, data: unknown, method = 'POST') =>
    (await context.request.fetch(origin + '/api' + path, { method, headers, data })).status()
  const screenshot = (name: string) => host.screenshot({ path: testInfo.outputPath(name + '.png'), animations: 'disabled' })
  try {
    await write(staff.request, '/login', { email: 'teacher@test.invalid', password: lecturerPassword })
    const [course, otherCourse] = (await read<Dashboard>(staff.request, '/dashboard')).courses
    const otherLecturer = execFileSync(process.execPath,
      ['--import', 'tsx', 'server/create-lecturer.ts', 'other-publisher@test.invalid', 'Other Publisher'],
      { env: { ...process.env, ...databaseEnv() }, encoding: 'utf8' })
    await write(otherStaff.request, '/login', { email: 'other-publisher@test.invalid',
      password: /^Password +([^\s]+)$/m.exec(otherLecturer)?.[1] })
    const group = await write<{ id: string }>(staff.request, '/groups', { course_id: course.id, name: 'Publication Group', color: '#6356b7' })
    const other = await write<{ id: string }>(staff.request, '/groups', { course_id: otherCourse.id, name: 'Other Publication Group', color: '#6356b7' })
    for (const [i, context] of [student, outsider].entries()) {
      const learner = await write<{ id: string }>(staff.request, '/students', { group_id: i ? other.id : group.id, first_name: 'Fictional', last_name: 'Publisher ' + i })
      const email = 'publication-' + i + '@fixture.invalid'
      const password = 'Fictional-Student-Password-42'
      const invite = await write<{ code: string }>(staff.request, '/student-accounts/' + learner.id + '/invitation', {email})
      expect(await status(context, '/student/activate', {code:invite.code,email})).toBe(202)
      expect(await status(context, '/account/verify/student', {
        token:emailToken(await emailLink(email,'student-activation')),password,confirmPassword:password,
      })).toBe(204)
    }
    const makeQuiz = (title: string, questions: Question[]) => write<{ id: string }>(staff.request, '/quizzes',
      { title, description: 'Fictional publication fixture', course_id: course.id, questions })
    const csv = await makeQuiz('CSV publication fixture', [])
    await host.goto('/quizzes/' + csv.id + '/edit')
    await host.getByRole('button', { name: 'Import questions', exact: true }).click()
    await host.getByLabel('Questions file').setInputFiles({ name: 'fixture.csv', mimeType: 'text/csv',
      buffer: Buffer.from('question,type,seconds,points,answer_1,answer_2,correct\nWhich number is larger?,single,30,1000,Two,One,1\nChoose a theme,poll,30,0,Light,Dark,\n') })
    await host.getByRole('dialog').getByRole('button', { name: 'Import questions' }).click()
    await host.getByRole('button', { name: 'Publish quiz' }).click()
    await confirmPublish(host)
    const csvPublication = await read<import('../shared/model').Quiz>(staff.request, '/quizzes/' + csv.id)
    expect(csvPublication.questions.map((q) => q.type)).toEqual(['single','poll'])
    expect(csvPublication.publication).toMatchObject({ guest:false, official:true })

    const original: Question = { id: 'publish-choice', text: 'Original version prompt', type: 'single',
      seconds: 40, points: 1000, mode: 'accuracy', shuffle: false, code: '', explanation: '',
      answers: [{ id: 'one', correct: true, text: 'One' }, { id: 'two', correct: false, text: 'Two' }] }
    const title = 'Publication access fixture'
    const record = await makeQuiz(title,[original])
    const route = '/quizzes/' + record.id
    const settings = { official:true, guest:true, registeredSolo:false, groups:[{ group:group.id, solo:true, private:true }] }
    const readQuiz = () => read<import('../shared/model').Quiz>(staff.request, route)
    await write(guest.request,'/guest/session',{})
    expect((await read<GuestCatalog>(guest.request,'/guest/library')).quizzes.some((q) => q.id === record.id)).toBe(false)
    await host.goto(route + '/edit')
    await host.getByRole('button', { name: 'Save', exact: true }).click()
    expect((await readQuiz()).status).toBe('draft')
    expect(await status(outsider, route+'/publish', { published:true, access:settings },'PATCH')).toBe(401)
    expect(await status(otherStaff, route+'/publish', { published:true, access:settings },'PATCH')).toBe(404)
    expect(await status(staff, route+'/publish', { published:true, access:{...settings, groups:[{ group:other.id, solo:true, private:true }]} },'PATCH')).toBe(422)
    const bad = { ...original, answers:original.answers.map((answer) => ({ ...answer, correct:false })) }
    const invalid = await staff.request.patch(origin + '/api' + route + '/publish', { headers, data:{
      published:true, quiz:{ ...await readQuiz(), questions:[bad] }, access:settings,
    } })
    expect(invalid.status()).toBe(422)
    expect(await invalid.json()).toMatchObject({ error:'Question 1 needs one correct answer.' })
    const foreignMedia = structuredClone(original)
    foreignMedia.image = '/media/5dc0a79a-8730-48c0-aaa7-4ab20fd2de2b'
    expect(await status(staff, route+'/publish', { published:true, quiz:{ ...await readQuiz(), questions:[foreignMedia] }, access:settings },'PATCH')).toBe(422)
    expect((await readQuiz()).status).toBe('draft')
    await write(staff.request,route,{ ...await readQuiz(), questions:[bad] },'PUT')
    await host.reload()
    await host.getByRole('button', { name:'Publish quiz' }).click()
    const invalidDialog = host.getByRole('dialog', { name:'Publish quiz' })
    await expect(invalidDialog.getByRole('alert')).toHaveText(/Question 1 needs one correct answer/)
    await expect(invalidDialog.getByRole('button',{ name:'Publish quiz', exact:true })).toBeDisabled()
    await screenshot('publication-validation')
    await invalidDialog.getByRole('button',{ name:'Go to question 1' }).click()
    await expect(invalidDialog).toHaveCount(0)
    await write(staff.request,route,{ ...await readQuiz(), questions:[original] },'PUT')
    await host.reload()

    await host.getByRole('combobox', { name:'Appearance' }).selectOption('dark')
    await host.getByRole('button', {name:'Publish quiz'}).click()
    const dialog = host.getByRole('dialog', { name:'Publish quiz' })
    await expect(dialog.getByRole('switch',{ name:'Public Guest Access'})).not.toBeChecked()
    await dialog.getByRole('switch',{ name:'Student Solo Practice'}).check()
    await dialog.getByRole('switch',{ name:'Student Private Rooms'}).check()
    for (const field of await dialog.getByRole('checkbox',{name:'Publication Group',exact:true}).all()) await field.check()
    await dialog.getByRole('switch',{ name:'Public Guest Access'}).check()
    await expect(dialog.getByText('Anyone will be able to access and practice this quiz without creating an account.')).toBeVisible()
    await screenshot('publication-aurora-dialog')
    await host.route('**/api' + route + '/publish', (request) => request.fulfill({ status:503, json:{ error:'Publication temporarily unavailable.' } }), { times:1 })
    await dialog.getByRole('button',{name:'Publish quiz',exact:true}).click()
    await expect(dialog.getByRole('alert')).toHaveText('Publication temporarily unavailable.')
    await expect(dialog.getByRole('switch',{ name:'Public Guest Access'})).toBeChecked()
    expect((await readQuiz()).status).toBe('draft')
    let calls = 0
    const capture = (request: import('@playwright/test').Request) => {
      if (request.method() === 'PATCH' && request.url().endsWith('/api' + route + '/publish')) calls++
    }
    host.on('request', capture)
    await dialog.getByRole('button', { name:'Publish quiz', exact:true }).click()
    await expect(dialog.getByRole('status')).toContainText('Quiz published successfully!')
    await screenshot('publication-success')
    await dialog.getByRole('button', { name:'Done', exact:true }).click()
    await expect(dialog).toHaveCount(0)
    host.off('request', capture)
    expect(calls).toBe(1)
    const published = await readQuiz()
    expect(published.status).toBe('published')
    expect(published.publication).toMatchObject(settings)
    const version = published.publication!.version
    const repeat = await Promise.all([1,2].map(() => write<import('../shared/publication').PublicationResult>(
      staff.request,route+'/publish',{ published:true,access:settings },'PATCH')))
    expect(repeat.map((result) => result.publication.version)).toEqual([version,version])
    await host.reload()
    await expect(host.getByText('Published · 1 questions')).toBeVisible()
    expect((await readQuiz()).publication?.version).toBe(version)
    await host.goto('/quizzes')
    const card = host.locator('.quiz-card').filter({ hasText:title })
    await expect(card.getByText('Public Guest Access')).toBeVisible()
    await card.getByRole('link',{ name:'Publication settings' }).click()
    await expect(dialog.getByRole('switch',{name:'Public Guest Access'})).toBeChecked()
    await host.setViewportSize({width:390,height:844})
    await expectNoOverflow(host)
    await dialog.screenshot({path:testInfo.outputPath('publication-mobile-dialog.png')})
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click()
    await expect(dialog).toBeHidden()
    await host.getByRole('combobox',{name:'Appearance'}).selectOption('light')
    await host.getByRole('combobox',{name:'Language'}).selectOption('hy')
    await host.getByRole('button',{name:'Հրապարակել վիկտորինան',exact:true}).click()
    await expect(host.getByRole('dialog').getByRole('switch',{name:'Հանրային հասանելիություն հյուրերին'})).toBeChecked()
    await expectNoOverflow(host)
    await host.getByRole('dialog').screenshot({path:testInfo.outputPath('publication-mobile-armenian-light.png'), animations:'disabled'})
    await expect(host.getByRole('dialog').getByRole('button',{name:'Չեղարկել',exact:true})).toBeVisible()
    const mobilePublic = host.getByRole('dialog').getByRole('switch',{name:'Հանրային հասանելիություն հյուրերին'})
    await mobilePublic.scrollIntoViewIfNeeded()
    await host.getByRole('dialog').screenshot({path:testInfo.outputPath('publication-mobile-armenian-controls.png'), animations:'disabled'})
    await host.keyboard.press('Escape')

    await visitor.goto('/guest/library')
    await visitor.getByRole('link',{ name:new RegExp(title) }).click()
    await visitor.getByRole('button',{name:'Start solo quiz'}).click()
    await visitor.getByRole('button',{name:'One',exact:true}).click()
    await visitor.getByRole('button',{name:'See results'}).click()
    await expect(visitor.getByRole('heading',{name:'Practice complete'})).toBeVisible()
    await visitor.screenshot({path:testInfo.outputPath('publication-guest-result.png')})
    const list = await read<import('../shared/practice').PracticeQuiz[]>(student.request,'/student/library')
    expect(list.find((q) => q.id === record.id)).toMatchObject({ solo:true,multiplayer:true })
    expect((await read<import('../shared/practice').PracticeQuiz[]>(outsider.request,'/student/library')).some((q) => q.id === record.id)).toBe(false)
    await practice.goto('/student/practice')
    await expect(practice.getByRole('heading',{name:title})).toBeVisible()
    await practice.screenshot({path:testInfo.outputPath('publication-student-library.png')})
    expect(await status(outsider,'/student/practice',{ quiz:record.id,group:group.id,mode:'classic',kind:'private' })).toBe(404)
    const privateRoom = await write<{id:string}>(student.request,'/student/practice',{ quiz:record.id,group:group.id,mode:'classic',kind:'private' })
    expect(privateRoom.id).toBeTruthy()
    const studentRoom = await write<{id:string}>(student.request,'/student/practice',{ quiz:record.id,group:group.id,mode:'classic',kind:'solo' })
    const studentPath = '/student/practice/' + studentRoom.id
    expect(await status(student,studentPath+'/action',{ action:'start',index:-1 })).toBe(204)
    expect(await status(student,studentPath+'/answer',{ question:original.id,selected:['one'] })).toBe(204)
    expect(await status(student,studentPath+'/action',{ action:'next',index:0 })).toBe(204)
    expect((await read<import('../shared/practice').PracticeState>(student.request,studentPath)).phase).toBe('completed')
    expect(await read(staff.request,'/groups/'+group.id+'/leaderboard')).toEqual([])

    const changed = { ...published, questions:[{ ...original,text:'Updated draft prompt' }] }
    await write(staff.request,route,changed,'PUT')
    expect((await readQuiz()).publication).toMatchObject({ version,pending:true,guest:true })
    const frozen = await write<GuestState>(guest.request,'/guest/solo',{ quiz:record.id,mode:'classic' })
    expect(frozen.question?.text).toBe(original.text)
    const assignment = await write<{id:string}>(staff.request,route+'/assign',{group_id:group.id})
    const classroom = await write<{id:string;pin:string}>(staff.request,'/games',{ assignment_id:assignment.id,ranked:true })
    const authorized = await write<{id:string}>(student.request,'/join',{ pin:classroom.pin,useAccount:true })
    expect(authorized.id).toBe(classroom.id)
    const player = await observeSocket(student,classroom.id)
    try {
      const connected = new Promise<void>((resolve,reject) => { player.once('connect',resolve); player.once('connect_error',reject) })
      player.connect()
      await connected
      await practice.goto('/play/'+classroom.id)
      await expect(practice.getByRole('heading',{name:'Waiting for the lecturer'})).toBeVisible()
      await write(staff.request,'/games/'+classroom.id+'/action',{ action:'start' })
      await expect(practice.getByRole('heading',{name:original.text})).toBeVisible()
      expect(await player.timeout(4500).emitWithAck('room:answer',{question:original.id,selected:['one']})).toEqual({ok:true})
      await write(staff.request,'/games/'+classroom.id+'/action',{ action:'finish' })
    } finally { player.close() }
    const board = await read<Leader[]>(staff.request,'/groups/'+group.id+'/leaderboard')
    expect(board[0]).toMatchObject({score:1000,played:1})

    const revoked = { official:false, guest:false, registeredSolo:false, groups:[] }
    await write(staff.request,route+'/publish',{published:true,access:revoked},'PATCH')
    const next = await readQuiz()
    expect(next.publication?.version).not.toBe(version)
    expect(next.publication).toMatchObject({ ...revoked,pending:false })
    expect((await read<GuestCatalog>(guest.request,'/guest/library')).quizzes.some((q) => q.id === record.id)).toBe(false)
    expect(await status(guest,'/guest/solo',{quiz:record.id,mode:'classic'})).toBe(404)
    expect(await status(student,'/student/practice',{quiz:record.id,group:group.id,kind:'solo',mode:'classic'})).toBe(404)
    expect(await status(staff,'/games',{assignment_id:assignment.id,ranked:true})).toBe(403)
    await write(staff.request,route+'/publish',{published:false},'PATCH')
    expect((await readQuiz()).status).toBe('draft')
    expect(await status(staff,'/games',{assignment_id:assignment.id,ranked:true})).toBe(409)
    await write(staff.request,route+'/archive',{ archived:true },'PATCH')
    expect(await status(staff,route+'/publish',{published:true,access:settings},'PATCH')).toBe(409)
    expect(await read(staff.request,'/groups/'+group.id+'/leaderboard')).toEqual(board)
  } finally { await Promise.all([staff.close(),student.close(),guest.close(),outsider.close(),otherStaff.close()]) }
})

test('Control Center protects owner access and manages live resources across the platform', async ({browser}, info) => {
  const operator=await browser.newContext()
  const staff=await browser.newContext()
  const stranger=await browser.newContext()
  const page=await operator.newPage()
  try {
    await write(staff.request,'/login',{email:'teacher@test.invalid',password:lecturerPassword})
    const lecturer=(await read<{user:{id:string}}>(staff.request,'/auth')).user
    expect((await staff.request.get(origin+'/api/admin/overview')).status()).toBe(401)
    expect((await stranger.request.get(origin+'/api/admin/overview')).status()).toBe(401)
    expect((await staff.request.get(origin+'/api/platform/applications')).status()).toBe(410)
    await setupOwner(operator,page)
    await page.screenshot({path:info.outputPath('control-center-overview.png'),fullPage:true})
    await page.getByRole('link',{name:'Organizations',exact:true}).click()
    await page.getByRole('button',{name:'Create organization',exact:true}).click()
    const editor=page.getByRole('dialog')
    await expect(editor.getByLabel('Suspend organization')).not.toBeChecked()
    await expect(editor.getByLabel('Archived')).not.toBeChecked()
    await expect(editor.getByLabel('Visibility')).toHaveValue('private')
    await editor.getByLabel('Organization name').fill('Control Center Fictional Lab')
    await editor.getByLabel('Description').fill('Organization for the fictional browser acceptance test.')
    await editor.getByLabel('Visibility').selectOption('public')
    await editor.getByLabel('Allow enrollment').check()
    await editor.getByLabel('Administrative reason').fill('Provision a fictional testing organization.')
    await editor.getByLabel('I confirm this administrative action').check()
    await editor.getByRole('button',{name:'Confirm',exact:true}).click()
    await expect(page.getByRole('row').filter({hasText:'Control Center Fictional Lab'})).toBeVisible()
    await page.screenshot({path:info.outputPath('control-center-organizations.png'),fullPage:true})
    const directory=await read<{rows:{id:string;name:string}[]}>(operator.request,'/admin/list/organizations?q=Control%20Center%20Fictional%20Lab')
    const organization=directory.rows[0].id
    expect((await controlRequest(staff,'assignment',{id:organization,lecturer:lecturer.id,assigned:true})).status()).toBe(401)
    expect((await operator.request.post(origin+'/api/admin/changes',{headers:{Origin:'https://invalid.example'},
      data:{action:'assignment',payload:{id:organization,lecturer:lecturer.id,assigned:true},confirm:true,reason:'Invalid origin'}})).status()).toBe(403)
    expect((await controlRequest(operator,'assignment',{id:organization,lecturer:lecturer.id,assigned:true,role:'manager'})).status()).toBe(422)
    expect((await controlRequest(operator,'assignment',{id:organization,lecturer:lecturer.id,assigned:true})).status()).toBe(204)
    const logo=await operator.request.put(origin+'/api/admin/organizations/'+organization+'/logo',{headers:{...headers,'Content-Type':'image/png',
      'X-Admin-Reason':encodeURIComponent('Fictional test logo.'),'X-Admin-Confirm':'true'},data:readFileSync('public/brand/byterival-email-logo.png')})
    expect(logo.status()).toBe(204)
    expect((await operator.request.get(origin+'/api/admin/organizations/'+organization+'/logo')).headers()['content-type']).toContain('image/webp')
    expect((await stranger.request.get(origin+'/api/admin/organizations/'+organization+'/logo')).status()).toBe(401)
    const course=(await (await controlRequest(operator,'course',{data:{title:'Control Fixture Course',description:'',color:'#6954b9',
      lecturer:lecturer.id,organization,archived:false}})).json()).id as string
    const group=(await (await controlRequest(operator,'group',{data:{name:'Control Fixture Group',description:'',color:'#6954b9',
      course,visibility:'open',archived:false}})).json()).id as string
    const staffGroups=await read<{id:string}[]>(staff.request,'/groups')
    expect(staffGroups.some(row=>row.id===group)).toBe(true)
    const quiz=await write<{id:string}>(staff.request,'/quizzes',{course_id:course,title:'Control Fixture Quiz',questions:[{
      id:'control-q',text:'Example?',type:'single',seconds:10,points:1000,mode:'accuracy',shuffle:false,code:'',explanation:'',
      answers:[{id:'a',text:'Yes',correct:true},{id:'b',text:'No',correct:false}],
    }]})
    await write(staff.request,'/quizzes/'+quiz.id+'/publish',{published:true,access:{official:true,registeredSolo:true,guest:true,
      groups:[],studentLive:{enabled:true,guests:true}}},'PATCH')
    const assignment=await write<{id:string}>(staff.request,'/quizzes/'+quiz.id+'/assign',{group_id:group})
    const room=await write<{id:string;pin:string}>(staff.request,'/games',{assignment_id:assignment.id,ranked:false,guests:true})
    expect((await read<{rows:{id:string}[]}>(operator.request,'/admin/rooms')).rows.some(row=>row.id===room.id)).toBe(true)
    await expectSocketError(await observeSocket(operator,room.id,'host'),/Room|sign|access|connect|not available/i)
    const settings=await read<Record<string,unknown>>(operator.request,'/admin/settings')
    expect((await controlRequest(operator,'settings',{...settings,maintenance:true})).status()).toBe(409)
    expect((await controlRequest(operator,'room',{id:room.id})).status()).toBe(204)
    expect((await controlRequest(operator,'room',{id:room.id})).status()).toBe(409)
    expect((await controlRequest(operator,'quiz',{id:quiz.id,change:'restrict'})).status()).toBe(204)
    const quizRows=await read<{rows:{guests:number;student_live:number}[]}>(operator.request,'/admin/list/quizzes?q=Control%20Fixture%20Quiz')
    expect(quizRows.rows[0]).toMatchObject({guests:0,student_live:0})
    const changed=await controlRequest(operator,'settings',{...settings,guests:false})
    expect(changed.status()).toBe(204)
    expect((await stranger.request.post(origin+'/api/guest/session',{headers})).status()).toBe(403)
    expect((await controlRequest(operator,'settings',settings)).status()).toBe(204)
    const announce={title:'Fictional announcement',title_hy:'',message:'<img src=x onerror=alert(1)>',message_hy:'',
      audience:'organization',organization,publishAt:Date.now()-1000,archived:false}
    const announcement=await controlRequest(operator,'announcement',{data:announce})
    expect(announcement.status()).toBe(200)
    const id=(await announcement.json()).id
    expect(await read<unknown[]>(stranger.request,'/announcements?context=lecturer')).toEqual([])
    expect(await read<unknown[]>(staff.request,'/announcements?context=lecturer')).toContainEqual(expect.objectContaining({id,title:announce.title}))
    const announcementPage=await staff.newPage()
    await announcementPage.goto('/courses')
    await expect(announcementPage.getByText(announce.message,{exact:true})).toBeVisible()
    await expect(announcementPage.locator('.platform-notices img')).toHaveCount(0)
    await announcementPage.close()
    expect((await controlRequest(operator,'announcement',{id,data:{...announce,archived:true}})).status()).toBe(200)
    const audit=await read<{rows:{action:string;success:number}[]}>(operator.request,'/admin/events/audit')
    expect(audit.rows).toContainEqual(expect.objectContaining({action:'room-emergency-terminated',success:1}))
    expect(audit.rows).toContainEqual(expect.objectContaining({action:'room-emergency-terminated',success:0}))
    const sections = [
      ['Overview','ByteRival Control Center','/overview'], ['Analytics','Analytics','/overview?days=30'],
      ['Organizations','Organizations','/list/organizations'], ['Lecturers','Lecturers','/list/lecturers'],
      ['Users','Users','/list/users'], ['Courses & Groups','Courses & Groups','/list/groups'],
      ['Enrollment Requests','Enrollment Requests','/list/enrollment'], ['Quizzes','Quizzes','/list/quizzes'],
      ['Live Rooms','Live Rooms','/rooms'], ['Email Center','Email Center','/email'],
      ['Announcements','Announcements','/list/announcements'], ['Security','Security','/events/security'],
      ['Audit Logs','Audit Logs','/events/audit'], ['System Health','System Health','/health'],
      ['Settings','Settings','/settings'],
    ]
    for (const [label, heading, path] of sections) {
      const navigation = page.getByRole('navigation',{name:'Control Center navigation'})
      await navigation.getByRole('link',{name:label,exact:true}).click()
      await expect(page.getByRole('heading',{name:heading,level:1,exact:true})).toBeVisible()
      expect((await operator.request.get(origin+'/api/admin'+path)).status()).toBe(200)
      expect((await stranger.request.get(origin+'/api/admin'+path)).status()).toBe(401)
    }
    await page.setViewportSize({width:390,height:844})
    await page.getByRole('button',{name:'Menu',exact:true}).click()
    await page.getByRole('link',{name:'Overview',exact:true}).click()
    await expect(page.getByRole('heading',{name:'ByteRival Control Center'})).toBeVisible()
    await expectNoOverflow(page)
    await page.screenshot({path:info.outputPath('control-center-mobile.png'),fullPage:true})
  } finally {await Promise.all([operator.close(),staff.close(),stranger.close()])}
})

test('approves a lecturer, activates a roster student and revokes old sessions', async ({ browser }, testInfo) => {
  const operator = await browser.newContext()
  const applicant = await browser.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true })
  const student = await browser.newContext()
  const other = await browser.newContext()
  const web = await applicant.newPage()
  const studentPage = await student.newPage()
  const admin = await operator.newPage()
  const request = (context:BrowserContext,path:string,data?:unknown,method=data===undefined?'GET':'POST') =>
    context.request.fetch(origin+'/api'+path,{method,headers,data})
  const status = async (context:BrowserContext,path:string,data?:unknown,method?:string) => (await request(context,path,data,method)).status()
  const email = 'new-lecturer@auth-fixture.invalid'
  const studentEmail = 'academy-student@auth-fixture.invalid'
  const password = 'Fictional authentication passphrase 42'
  const replacement = 'Fictional replacement passphrase 57'
  try {
    const operatorEmail = 'platform-owner@auth-fixture.invalid'
    const provisioned = execFileSync(process.execPath,['--import','tsx','server/create-lecturer.ts',operatorEmail,'Platform Owner Fixture'],{
      env:{...process.env,...databaseEnv()},encoding:'utf8',
    })
    const operatorPassword = /^Password +([^\s]+)$/m.exec(provisioned)?.[1]
    expect(operatorPassword).toHaveLength(24)
    await write(operator.request,'/login',{email:operatorEmail,password:operatorPassword})
    expect(await status(operator,'/admin/list/applications')).toBe(401)
    await setupOwner(operator)
    expect(await status(other,'/admin/list/applications')).toBe(401)
    await web.goto('/account/lecturer/apply')
    await expect(web.getByRole('heading',{level:1})).toHaveText('Your ByteRival account')
    await expect(web.getByText('Guest Mode',{exact:true})).toHaveCount(0)
    await web.getByLabel('First name').fill('Mariam')
    await web.getByLabel('Last name').fill('Fixture')
    await web.getByLabel('Email address').fill(email)
    await web.getByLabel('Organization (optional)').fill('Fictional Institute')
    await web.getByLabel('Password',{exact:true}).fill(password)
    await web.getByLabel('Repeat password').fill(password)
    await web.getByRole('button',{name:'Submit application'}).click()
    await expect(web.getByRole('status')).toContainText('Check your email')
    expect(await status(applicant,'/login',{email,password})).toBe(401)
    expect(await status(applicant,'/account/apply',{first_name:'Mariam',last_name:'Fixture',email,password,
      confirmPassword:password,role:'administrator'})).toBe(422)
    const verification = await emailLink(email,'lecturer-verification')
    const token = emailToken(verification)
    expect(await status(applicant,'/account/verify/student',{token,password,confirmPassword:password})).toBe(400)
    await web.goto(verification)
    await expect(web.getByRole('heading',{name:'Verify your email'})).toBeVisible()
    expect(await status(applicant,'/login',{email,password})).toBe(401)
    expect(await status(other,'/account/verify/lecturer',{token,password:'Incorrect application password'})).toBe(400)
    await web.getByLabel('Application password').fill(password)
    await web.getByRole('button',{name:'Verify email',exact:true}).click()
    await expect(web.getByRole('status')).toContainText('awaiting administrator approval')
    expect(await status(applicant,'/account/verify/lecturer',{token,password})).toBe(400)
    expect(await status(applicant,'/login',{email,password})).toBe(401)
    await admin.goto('/admin/lecturers')
    const application = admin.getByRole('row').filter({hasText:'Mariam Fixture'}).filter({hasText:'Fictional Institute'})
    await application.getByRole('button',{name:'Approve application',exact:true}).click()
    const dialog=admin.getByRole('dialog')
    await dialog.getByLabel('Administrative reason').fill('Approved fictional lecturer.')
    await dialog.getByLabel('I confirm this administrative action').check()
    await dialog.getByRole('button',{name:'Confirm',exact:true}).click()
    await expect(application).toContainText('approved')
    await write(applicant.request,'/login',{email,password})
    const signedIn = await read<{user:{id:string;platformAdmin:boolean}}>(applicant.request,'/auth')
    expect(signedIn.user.platformAdmin).toBe(false)
    expect(await status(applicant,'/admin/list/applications')).toBe(401)
    const [course] = (await read<Dashboard>(applicant.request,'/dashboard')).courses
    const [foreignCourse] = (await read<Dashboard>(operator.request,'/dashboard')).courses
    expect(await status(applicant,'/courses/'+foreignCourse.id)).toBe(404)
    const group = await write<{id:string}>(applicant.request,'/groups',{course_id:course.id,name:'Auth fixture group',color:'#6356b7'})
    const roster = await write<{id:string}>(applicant.request,'/students',{
      group_id:group.id,first_name:'Academy',last_name:'Fixture',
    })
    expect(await status(operator,'/student-accounts/'+roster.id+'/invitation',{email:studentEmail})).toBe(404)
    const invitation = await write<{code:string;link:string}>(applicant.request,'/student-accounts/'+roster.id+'/invitation',{email:studentEmail,send:true})
    expect(await status(student,'/student/activate',{code:invitation.code,email:'wrong@auth-fixture.invalid'})).toBe(409)
    await studentPage.goto(invitation.link)
    await studentPage.getByLabel('Email address').fill(studentEmail)
    await studentPage.getByRole('button',{name:'Send activation email'}).click()
    await expect(studentPage.getByRole('status')).toContainText('Check your email')
    expect(await status(student,'/student/login',{email:studentEmail,password})).toBe(401)
    const activation = await emailLink(studentEmail,'student-activation')
    await studentPage.goto(activation)
    await studentPage.getByLabel('Password',{exact:true}).fill(password)
    await studentPage.getByLabel('Repeat password').fill(password)
    await studentPage.getByRole('button',{name:'Verify email',exact:true}).click()
    await expect(studentPage.getByRole('status')).toContainText('account is ready')
    expect((await read<{user:{id:string}}>(student.request,'/student/auth')).user.id).toBe(roster.id)
    expect((await read<{groups:{id:string}[]}>(student.request,'/student/home')).groups.map((g) => g.id)).toEqual([group.id])
    expect(await status(applicant,'/student-accounts/'+roster.id+'/invitation',{email:studentEmail})).toBe(409)

    const question:Question = {id:'auth-game-question',text:'Which word describes a secure classroom?',type:'single',seconds:30,
      mode:'accuracy',points:1000,shuffle:false,code:'',explanation:'',answers:[{id:'first',text:'Verified',correct:true},{id:'second',text:'Shared',correct:false}]}
    const quiz = await write<{id:string}>(applicant.request,'/quizzes',{title:'Authorization classroom fixture',course_id:course.id,questions:[question]})
    expect(await status(operator,'/quizzes/'+quiz.id)).toBe(404)
    await write(applicant.request,'/quizzes/'+quiz.id+'/publish',{published:true},'PATCH')
    const assignment = await write<{id:string}>(applicant.request,'/quizzes/'+quiz.id+'/assign',{group_id:group.id})
    const game = await write<{id:string;pin:string}>(applicant.request,'/games',{assignment_id:assignment.id,ranked:true,accountOnly:true})
    expect(await status(student,'/join',{pin:game.pin,useAccount:true})).toBe(200)
    expect(await status(student,'/player/'+game.id+'/leaderboard')).toBe(200)

    await studentPage.goto('/account/forgot/student')
    await studentPage.getByLabel('Email address').fill(studentEmail)
    await studentPage.getByRole('button',{name:'Send reset link'}).click()
    await expect(studentPage.getByRole('status')).toContainText('If an eligible account')
    const reset = await emailLink(studentEmail,'student-reset')
    expect(await status(other,'/account/forgot/student',{email:'absent@auth-fixture.invalid'})).toBe(202)
    await studentPage.goto(reset)
    await studentPage.getByLabel('Password',{exact:true}).fill(replacement)
    await studentPage.getByLabel('Repeat password').fill(replacement)
    await studentPage.getByRole('button',{name:'Save password'}).click()
    await expect(studentPage.getByRole('status')).toContainText('Password updated')
    expect(await status(student,'/student/home')).toBe(401)
    expect(await status(student,'/player/'+game.id+'/leaderboard')).toBe(403)
    await expectSocketError(await observeSocket(student,game.id),/unauthorized/i)
    expect(await status(student,'/student/login',{email:studentEmail,password})).toBe(401)
    expect(await status(student,'/student/login',{email:studentEmail,password:replacement})).toBe(204)
    expect(await status(student,'/join',{pin:game.pin,useAccount:true})).toBe(200)
    expect(await status(student,'/player/'+game.id+'/leaderboard')).toBe(200)
    expect(await status(student,'/account/reset/student',{token:emailToken(reset),password,confirmPassword:password})).toBe(400)
    expect(await status(student,'/student/logout',{})).toBe(204)
    expect(await status(student,'/student/home')).toBe(401)

    expect((await controlRequest(operator,'account',{role:'lecturer',id:signedIn.user.id,change:'suspend'})).status()).toBe(204)
    expect(await status(applicant,'/dashboard')).toBe(401)
    expect(await status(applicant,'/login',{email,password})).toBe(401)
    expect((await controlRequest(operator,'account',{role:'lecturer',id:signedIn.user.id,change:'restore'})).status()).toBe(204)
    expect(await status(applicant,'/login',{email,password})).toBe(200)
    expect(await status(applicant,'/account/forgot/lecturer',{email})).toBe(202)
    const lecturerReset = emailToken(await emailLink(email,'lecturer-reset'))
    expect(await status(other,'/account/reset/lecturer',{token:lecturerReset,password:replacement,confirmPassword:replacement})).toBe(204)
    expect(await status(applicant,'/dashboard')).toBe(401)
    expect(await status(applicant,'/login',{email,password})).toBe(401)
    expect(await status(applicant,'/login',{email,password:replacement})).toBe(200)
    expect(await status(other,'/account/reset/lecturer',{token:lecturerReset,password,confirmPassword:password})).toBe(400)
    await web.screenshot({path:testInfo.outputPath('lecturer-authentication.png')})
  } finally { await Promise.all([operator.close(),applicant.close(),student.close(),other.close()]) }
})

test('verified enrollment preserves the existing roster and student hosting isolates practice scores', async ({ browser }, info) => {
  const staff = await browser.newContext()
  const learner = await browser.newContext({ viewport: { width:390,height:844 }, isMobile:true })
  const guest = await browser.newContext()
  const stranger = await browser.newContext()
  const staffPage = await staff.newPage()
  const studentPage = await learner.newPage()
  const guestPage = await guest.newPage()
  const email = 'universe-verification@fictional.invalid'
  const password = 'Fictional enrollment passphrase 42'
  const call = (context: BrowserContext, path: string, data?: unknown, method=data===undefined?'GET':'POST') =>
    context.request.fetch(origin+'/api'+path,{ headers,method,data })
  try {
    await write(staff.request,'/login',{email:'teacher@test.invalid',password:lecturerPassword})
    await setupOwner(staff)
    const course=(await read<Dashboard>(staff.request,'/dashboard')).courses[0]
    const group=await write<{id:string}>(staff.request,'/groups',{course_id:course.id,name:'Enrollment fixture group',color:'#6356b7'})
    const record=await write<{id:string}>(staff.request,'/students',{first_name:'Nare',last_name:'Fixture',group_id:group.id})
    const created=await controlRequest(staff,'organization',{data:{name:'Example Learning Lab',description:'Fictional test organization',
      website:null,visibility:'public',enrollment:true,suspended:false,archived:false}})
    expect(created.status()).toBe(200)
    const organization=await created.json() as { id:string }
    const lecturer=(await read<{user:{id:string}}>(staff.request,'/auth')).user
    expect((await controlRequest(staff,'assignment',{id:organization.id,lecturer:lecturer.id,assigned:true})).status()).toBe(204)
    expect((await controlRequest(staff,'course',{id:course.id,data:{title:course.title,description:'',color:course.color,
      archived:false,lecturer:lecturer.id,organization:organization.id}})).status()).toBe(200)
    expect((await call(staff,'/groups/'+group.id+'/discovery',{visibility:'closed'},'PUT')).status()).toBe(204)
    const signup={email,password,confirmPassword:password,first_name:'Nare',last_name:'Fixture'}
    expect((await call(learner,'/student/register/email',signup)).status()).toBe(202)
    expect((await call(learner,'/student/login',{email,password})).status()).toBe(401)
    const link=await emailLink(email,'student-registration')
    const token=emailToken(link)
    await studentPage.goto(link)
    await expect(studentPage.getByLabel('Registration password')).toBeVisible()
    await studentPage.reload()
    await expect(studentPage.getByLabel('Code from your verification email')).toHaveCount(0)
    const phoneFallback=await learner.newPage()
    await phoneFallback.goto('/account/verify/student-registration')
    await phoneFallback.getByLabel('Code from your verification email').fill(token)
    await phoneFallback.getByLabel('Registration password').fill('Wrong fictional password')
    await phoneFallback.getByRole('button',{name:'Verify email',exact:true}).click()
    await expect(phoneFallback.getByRole('alert')).toContainText('invalid or expired')
    await phoneFallback.getByLabel('Registration password').fill(password)
    await phoneFallback.getByRole('button',{name:'Verify email',exact:true}).click()
    await expect(phoneFallback.getByRole('status')).toContainText('Email verified')
    await phoneFallback.close()
    await studentPage.goto('/student/enrollment')
    expect((await call(stranger,'/student/register/email/verify',{token,password})).status()).toBe(400)
    expect((await call(learner,'/student/enrollment/requests',{group:group.id})).status()).toBe(404)
    expect((await call(staff,'/groups/'+group.id+'/discovery',{visibility:'open'},'PUT')).status()).toBe(204)
    await studentPage.reload()
    await studentPage.getByLabel('Organization',{exact:true}).selectOption(organization.id)
    await studentPage.getByLabel('Course',{exact:true}).selectOption(course.id)
    await studentPage.getByLabel('Group',{exact:true}).selectOption(group.id)
    await studentPage.getByRole('button',{name:'Send join request'}).click()
    await expect(studentPage.getByText('Pending approval',{exact:true})).toBeVisible()
    await studentPage.screenshot({path:info.outputPath('student-enrollment.png'),fullPage:true})
    const [request]=await read<{id:string}[]>(learner.request,'/student/enrollment/requests')
    const duplicates=await Promise.all([1,2,3].map(()=>call(learner,'/student/enrollment/requests',{group:group.id})))
    expect(await Promise.all(duplicates.map(async response=>(await response.json()).id))).toEqual([request.id,request.id,request.id])
    expect((await read<{groups:unknown[]}>(learner.request,'/student/home')).groups).toEqual([])
    expect((await call(stranger,'/student-requests/'+request.id,{decision:'approve',create:true},'PUT')).status()).toBe(401)
    expect((await call(staff,'/student-requests/'+request.id,{decision:'approve',create:true},'PUT')).status()).toBe(409)
    const consent=await write<{code:string}>(learner.request,'/student/link-code',{})
    await staffPage.goto('/student-requests')
    await staffPage.getByRole('button',{name:'Review request'}).click()
    await staffPage.getByLabel('Existing academic record').selectOption(record.id)
    await staffPage.screenshot({path:info.outputPath('lecturer-student-requests.png'),fullPage:true})
    await staffPage.getByLabel('Student linking code').fill(consent.code)
    await staffPage.getByRole('button',{name:'Approve',exact:true}).click()
    await expect(staffPage.getByText('No requests match these filters.')).toBeVisible()
    const home=await read<{groups:{id:string}[];officialCount:number}>(learner.request,'/student/home')
    expect(home.groups.map(row=>row.id)).toContain(group.id)

    const mediaUpload = await staff.request.post(origin + '/api/upload', { headers: { ...headers, 'Content-Type':'image/png' },
      data:readFileSync('public/brand/byterival-email-logo.png') })
    expect(mediaUpload.status()).toBe(201)
    const { url: fixtureImage } = await mediaUpload.json() as { url:string }
    const question:Question={ id:'student-live-q',type:'single',text:'A fictional practice question?',seconds:12,points:1000,mode:'accuracy',
      shuffle:false,code:'',explanation:'Synthetic reveal only.', image:fixtureImage, imageAlt:'Fictional quiz illustration',
      answers:[{id:'yes',text:'Yes',correct:true},{id:'no',text:'No',correct:false}] }
    const quiz=await write<{id:string}>(staff.request,'/quizzes',{course_id:course.id,title:'Fictional student live quiz',questions:[question]})
    expect((await call(learner,'/student/live',{quiz:quiz.id,audience:'guest'})).status()).toBe(404)
    await write(staff.request,'/quizzes/'+quiz.id+'/publish',{published:true,access:{ official:true,registeredSolo:true,guest:false,groups:[],
      studentLive:{enabled:true,guests:true} }},'PATCH')
    expect((await call(guest,'/student/live',{quiz:quiz.id,audience:'guest'})).status()).toBe(401)
    await studentPage.goto('/student/live')
    await studentPage.getByLabel('Quiz',{exact:true}).selectOption(quiz.id)
    await studentPage.getByLabel('Room access').selectOption('guest')
    await studentPage.getByRole('button',{name:'Create practice room'}).click()
    await studentPage.waitForURL('**/student-host/*')
    const live=await read<{rooms:{id:string;pin:string}[]}>(learner.request,'/student/live')
    const room=live.rooms[0]
    await expect(studentPage.getByRole('img',{name:'Scan the QR code to join'})).toBeVisible()
    await studentPage.screenshot({path:info.outputPath('student-live-host.png'),fullPage:true})
    await guestPage.goto('/join?pin='+room.pin+'&guest=1')
    await guestPage.getByLabel('Nickname').fill('Fictional guest')
    await guestPage.getByRole('button',{name:'Continue as Guest',exact:true}).click()
    await guestPage.waitForURL('**/play/'+room.id)
    await expect(studentPage.getByText('Fictional guest',{exact:true})).toBeVisible()
    expect((await call(staff,'/games/'+room.id+'/action',{action:'start'})).status()).toBe(404)
    expect((await call(guest,'/student/live/'+room.id+'/action',{action:'start'})).status()).toBe(401)
    await studentPage.getByRole('button',{name:'Start game'}).click()
    await expect(guestPage.getByRole('heading',{name:question.text})).toBeVisible()
    const hostImage = studentPage.getByRole('img',{name:'Fictional quiz illustration'})
    await expect(hostImage).toHaveAttribute('src',fixtureImage + '?studentLive=' + room.id)
    await expect.poll(() => hostImage.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    expect((await stranger.request.get(origin + fixtureImage + '?studentLive=' + room.id)).status()).toBe(404)
    await guestPage.getByRole('button',{name:'Yes'}).click()
    await expect(guestPage.getByText('Answer saved automatically.',{exact:false})).toBeVisible()
    expect((await call(learner,'/student/live/'+room.id+'/action',{action:'finish'})).status()).toBe(204)
    expect((await read<{officialCount:number}>(learner.request,'/student/home')).officialCount).toBe(home.officialCount)
  } finally {await Promise.all([staff.close(),learner.close(),guest.close(),stranger.close()])}
})

test('editable live answers and public room admission work with stale and active sessions', async ({ browser, browserName }) => {
  await stopBackend()
  await startBackend(true)
  const host = await browser.newContext()
  const mobileSettings = browserName === 'webkit' ? devices['iPhone 15'] : devices['Pixel 7']
  const anonymous = await browser.newContext({ ...mobileSettings, reducedMotion: 'reduce' })
  const pending = await browser.newContext({ ...mobileSettings, reducedMotion: 'reduce', colorScheme: 'light' })
  const signedIn = await browser.newContext({ ...mobileSettings, reducedMotion: 'reduce' })
  const stale = await browser.newContext({ ...mobileSettings, reducedMotion: 'reduce' })
  const cookieOrigin = { url: origin }
  const call = (context: BrowserContext, path: string, data: unknown) =>
    context.request.post(origin + '/api' + path, { headers, data })
  const page = await anonymous.newPage()
  const staff = await host.newPage()
  try {
    await write(host.request, '/login', { email: 'teacher@test.invalid', password: lecturerPassword })
    const course = (await read<Dashboard>(host.request, '/dashboard')).courses[0]
    const group = await write<{ id: string }>(host.request, '/groups', { course_id: course.id, name: 'Editable classroom', color: '#6356b7' })
    const questions: Question[] = [{
      id: 'editable-choice', text: 'Pick the first three Greek letters', type: 'multiple', seconds: 15,
      points: 1000, mode: 'accuracy', shuffle: false, code: '', explanation: '',
      answers: ['Alpha', 'Beta', 'Gamma', 'Delta'].map((text) => ({ id: text.toLowerCase(), text, correct: text !== 'Delta' })),
    }, {
      id: 'editable-typed', text: 'Type an editable answer', type: 'typed', seconds: 15,
      points: 1000, mode: 'accuracy', shuffle: false, code: '', explanation: '', answers: [],
      interaction: { kind: 'typed', accepted: ['exact'], caseSensitive: false, collapseSpaces: true },
    }]
    const quiz = await write<{ id: string }>(host.request, '/quizzes', { course_id: course.id, title: 'Editable answers fixture', questions })
    const path = '/quizzes/' + quiz.id + '/publish'
    const settings = { official: true, registeredSolo: true, guest: false, groups: [{ group: group.id, solo: true, private: true }] }
    await write(host.request, path, { published: true, access: settings }, 'PATCH')
    const assignment = await write<{ id: string }>(host.request, '/quizzes/' + quiz.id + '/assign', { group_id: group.id, name: 'Editable fixture' })
    expect((await call(host, '/games', { assignment_id: assignment.id, ranked: false, guests: true })).status()).toBe(422)
    await write(host.request, path, { published: true, access: { ...settings, guest: true } }, 'PATCH')
    const open = await write<{ id: string; pin: string }>(host.request, '/games', { assignment_id: assignment.id, ranked: false, guests: true })
    const closed = await write<{ id: string; pin: string }>(host.request, '/games', { assignment_id: assignment.id, ranked: true, accountOnly: true })
    const noGuest = await write<{ id: string; pin: string }>(host.request, '/games', { assignment_id: assignment.id, ranked: false, guests: false })
    for (const room of [closed, noGuest]) {
      const denied = await call(anonymous, '/join', { pin: room.pin, nickname: 'Denied', guestMode: true })
      expect(denied.status()).toBe(403)
      expect(await denied.json()).toEqual({ error: 'This room requires an authorized student account.' })
      expect((await call(anonymous, '/join', { pin: room.pin, nickname: 'Denied' })).status()).toBe(403)
    }
    const learner = { first_name: 'Pending', last_name: 'Verification', email: 'editable-pending@fictional.invalid',
      password: 'Fictional-Student-Password-42', confirmPassword: 'Fictional-Student-Password-42' }
    expect((await call(pending, '/student/register', learner)).status()).toBe(202)
    expect((await call(pending, '/student/login', learner)).status()).toBe(401)
    const active = { ...learner, first_name: 'Other', email: 'editable-active@fictional.invalid' }
    expect((await call(signedIn, '/student/register', active)).status()).toBe(202)
    expect((await call(signedIn, '/student/register/verify', { code: await verificationCode(active.email) })).status()).toBe(204)
    expect(await read(signedIn.request, '/student/auth')).toMatchObject({ user: { email: active.email } })
    const oldAccountPath = await call(signedIn, '/join', { pin: open.pin, useAccount: true })
    expect(oldAccountPath.status()).toBe(403)
    expect(await oldAccountPath.json()).toEqual({ error: 'Sign in with a student account verified for this group.' })
    // The guest cookie is syntactically valid but has no server-side session after a restart.
    await stale.addCookies([{ ...cookieOrigin, name: 'qa_guest', value: 'g'.repeat(43) },
      { ...cookieOrigin, name: 'qa_student', value: 'bad-cookie' }])
    const joinGuestRoom = async (visitor: Page, link: string, nickname: string, typePin = false) => {
      await visitor.goto(link)
      if (typePin) await visitor.getByRole('textbox', { name: 'Game PIN' }).fill(open.pin)
      const form = visitor.locator('#arena-entry-form')
      await expect(form.getByRole('button', { name: 'Continue as Guest', exact: true })).toBeVisible()
      await form.getByLabel('Nickname').fill(nickname)
      await form.getByRole('button', { name: 'Continue as Guest', exact: true }).click()
      await expect(visitor.getByRole('heading', { name: 'Waiting for the lecturer' })).toBeVisible()
      await expectNoOverflow(visitor)
    }
    await staff.goto('/host/' + open.id)
    const invitation = await staff.locator('a.guest-invite-link').getAttribute('href')
    expect(invitation).toContain('/join?pin=' + open.pin + '&guest=1')
    const qrPath = new URL(invitation!).pathname + new URL(invitation!).search
    await joinGuestRoom(page, '/join', 'Anonymous PIN', true)
    const pendingPage = await pending.newPage()
    await joinGuestRoom(pendingPage, qrPath, 'Unverified QR')
    await joinGuestRoom(await signedIn.newPage(), '/join?pin=' + open.pin, 'Signed-in guest')
    await joinGuestRoom(await stale.newPage(), '/join?pin=' + open.pin, 'Stale cookies guest')
    const authCookie = (await signedIn.cookies(origin)).find((cookie) => cookie.name === 'qa_student')!
    const digest = createHash('sha256').update(authCookie.value).digest('hex')
    if (postgresTest) {
      const { default: pg } = await import('pg')
      const client = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED, options: '-c search_path=' + testSchema })
      await client.connect()
      try { await client.query('UPDATE student_sessions SET expires=1 WHERE digest=$1', [digest]) }
      finally { await client.end() }
    } else {
      const { DatabaseSync } = await import('node:sqlite')
      const db = new DatabaseSync(join(dir, 'browser.sqlite'))
      try { db.prepare('UPDATE student_sessions SET expires=1 WHERE digest=?').run(digest) }
      finally { db.close() }
    }
    expect(await read(signedIn.request, '/student/auth')).toMatchObject({ user: null })
    await joinGuestRoom(await signedIn.newPage(), qrPath, 'Signed-in guest')
    const countsBefore = await read<Dashboard>(host.request, '/dashboard')
    const participants = new Set((await anonymous.cookies(origin)).filter((c) => c.name === 'qa_p_' + open.id).map((c) => c.value))
    expect(participants.size).toBe(1)
    await joinGuestRoom(page, qrPath, 'Anonymous PIN')
    expect(new Set((await anonymous.cookies(origin)).filter((c) => c.name === 'qa_p_' + open.id).map((c) => c.value))).toEqual(participants)
    expect((await anonymous.request.get(origin + '/api/player/' + open.id + '/leaderboard')).status()).toBe(403)
    await expectSocketError(await observeSocket(anonymous, closed.id), /unauthorized/i)

    await write(host.request, '/games/' + open.id + '/action', { action: 'start' })
    const alpha = page.getByRole('button', { name: /^Alpha/ })
    const beta = page.getByRole('button', { name: /^Beta/ })
    const gamma = page.getByRole('button', { name: /^Gamma/ })
    await alpha.click()
    await beta.click()
    await gamma.click()
    await beta.click()
    await expect(page.getByText('Answer saved automatically. You can still edit it.')).toBeVisible()
    await expect(page.getByRole('button', { name: /confirm answer|submit answer/i })).toHaveCount(0)
    await expect(beta).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByText(/of 3 correct answers selected/)).toHaveCount(0)
    await page.reload()
    await expect(gamma).toHaveAttribute('aria-pressed', 'true')
    await write(host.request, '/games/' + open.id + '/action', { action: 'pause' })
    await expect(page.getByText('Question paused')).toBeVisible()
    await expect(alpha).toBeDisabled()
    await write(host.request, '/games/' + open.id + '/action', { action: 'resume' })
    await expect(alpha).toBeEnabled()
    await write(host.request, '/games/' + open.id + '/action', { action: 'reveal' })
    await expect(page.getByText('2 of 3 correct answers selected · 667 points')).toBeVisible()
    await expectNoOverflow(page)
    await write(host.request, '/games/' + open.id + '/action', { action: 'next' })
    await write(host.request, '/games/' + open.id + '/action', { action: 'next' })
    const typed = page.getByLabel('Your answer')
    await typed.fill('draft')
    await typed.fill('exact')
    await expect(page.getByText('Answer saved automatically. You can still edit it.')).toBeVisible()
    await stopBackend()
    await startBackend(true)
    await page.reload()
    await expect(page.getByLabel('Your answer')).toHaveValue('exact')
    await write(host.request, '/games/' + open.id + '/action', { action: 'finish' })
    const report = await read<SessionReport>(host.request, '/reports/' + open.id)
    expect(report).toMatchObject({ retainedAnswers: false, answers: [], rankings: [] })
    expect(await read(page.request, '/player/' + open.id + '/results')).toMatchObject({ score: 1667, correct: 1 })
    const countsAfter = await read<Dashboard>(host.request, '/dashboard')
    expect(countsAfter.metrics.students).toBe(countsBefore.metrics.students)

    const shortQuiz = await write<{ id: string }>(host.request, '/quizzes', {
      course_id: course.id, title: 'Reconnect and auto-timeout fixture', questions: [{ ...questions[0], seconds: 5 }],
    })
    await write(host.request, '/quizzes/' + shortQuiz.id + '/publish', {
      published: true, access: { ...settings, guest: true },
    }, 'PATCH')
    await write(anonymous.request, '/guest/session', {})
    const guestRun = await write<GuestState>(anonymous.request, '/guest/solo', { quiz: shortQuiz.id, mode: 'classic' })
    await page.goto('/guest/solo/' + guestRun.id)
    await page.getByRole('button', { name: /^Alpha/ }).click()
    await page.getByRole('button', { name: /^Beta/ }).click()
    await expect(page.getByText('Answer saved automatically. You can still edit it.')).toBeVisible()
    await expect(page.getByText('2 of 3 correct answers selected · 667 points')).toBeVisible({ timeout: 12_000 })
    await page.getByRole('button', { name: 'See results' }).click()
    await expect(page.getByRole('heading', { name: 'Practice complete' })).toBeVisible()

    expect((await call(signedIn, '/student/login', { email: active.email, password: active.password })).status()).toBe(204)
    const library = await read<{ id: string; groupId: string }[]>(signedIn.request, '/student/library')
    const available = library.find((quiz) => quiz.id === shortQuiz.id)!
    expect(available).toBeDefined()
    const solo = await write<{ id: string }>(signedIn.request, '/student/practice', {
      quiz: shortQuiz.id, group: available.groupId, kind: 'solo', mode: 'classic',
    })
    const practicePage = await signedIn.newPage()
    await practicePage.goto('/student/room/' + solo.id)
    await practicePage.getByRole('button', { name: 'Start practice' }).click({ timeout: 8000 })
    await practicePage.getByRole('button', { name: /^Alpha/ }).click({ timeout: 8000 })
    await expect(practicePage.getByText('Answer saved automatically. You can still edit it.')).toBeVisible()
    await signedIn.setOffline(true)
    await practicePage.getByRole('button', { name: /^Beta/ }).click()
    await expect(practicePage.getByText('Connection lost. Waiting to save your changes…')).toBeVisible()
    await signedIn.setOffline(false)
    await expect(practicePage.getByText('Answer saved automatically. You can still edit it.')).toBeVisible()
    await expect(practicePage.getByText('2 of 3 correct answers selected · 667 points')).toBeVisible({ timeout: 12_000 })
  } finally {
    await Promise.all([host, anonymous, pending, signedIn, stale].map((context) => context.close()))
  }
})

test('private integrity streams report departures and preserve editing in every monitoring mode', async ({ browser, browserName }, info) => {
  await stopBackend()
  await startBackend(true)
  const host = await browser.newContext()
  const settings = browserName === 'webkit' ? devices['iPhone 15'] : browserName === 'firefox'
    ? { viewport: { width: 390, height: 844 } } : devices['Pixel 7']
  const student = await browser.newContext({ ...settings, reducedMotion:'reduce' })
  const studentPage = await student.newPage()
  const monitor = await host.newPage()
  const hostPage = await host.newPage()
  try {
    await write(host.request, '/login', { email:'teacher@test.invalid', password:lecturerPassword })
    const course = (await read<Dashboard>(host.request, '/dashboard')).courses[0]
    const group = await write<{id:string}>(host.request, '/groups', { course_id:course.id, name:'Private monitoring class', color:'#6356b7' })
    const roster = await write<{code:string}>(host.request,'/students',{ group_id:group.id, first_name:'Integrity', last_name:'Student' })
    const template = { seconds:30, points:1000, mode:'accuracy' as const, shuffle:false, code:'', explanation:'' }
    const questions: Question[] = [
      { ...template, id:'integrity-typed', type:'typed', text:'Type a protected phrase', answers:[],
        interaction:{kind:'typed',accepted:['Fictional answer 42'],caseSensitive:false,collapseSpaces:true} },
      { ...template, id:'integrity-puzzle', type:'puzzle', text:'Reorder the protected puzzle', answers:[],
        interaction:{kind:'puzzle',items:[{id:'first',text:'Step one'},{id:'second',text:'Step two'}], sequences:[['first','second']]} },
      { ...template, id:'integrity-match', type:'match', text:'Update your matching pairs', answers:[],
        interaction:{kind:'match',left:[{id:'one',text:'Term one'},{id:'two',text:'Term two'}],
          right:[{id:'red',text:'Meaning red'},{id:'blue',text:'Meaning blue'}],pairs:[['one','red'],['two','blue']]} },
    ]
    const quiz = await write<{id:string}>(host.request,'/quizzes',{ course_id:course.id, title:'Monitoring test quiz', questions })
    await write(host.request,'/quizzes/'+quiz.id+'/publish',{published:true},'PATCH')
    const assignment = await write<{id:string}>(host.request,'/quizzes/'+quiz.id+'/assign',{ group_id:group.id,name:'Integrity quiz fixture' })
    const makeRoom=(mode:string)=>write<{id:string;pin:string}>(host.request,'/games',{assignment_id:assignment.id, monitoring:mode})
    const room=await makeRoom('strict')
    const action=(action:string,id=room.id)=>write(host.request,'/games/'+id+'/action',{action})
    const report=()=>read<IntegrityReport>(host.request,'/integrity/'+room.id)
    const participant=monitor.locator('.award-ranking > li').filter({hasText:'Integrity Student'})
    const copy=async (selector='[data-quiz-content] h1',kind='copy')=>studentPage.locator(selector).evaluate(
      (el,type)=>el.dispatchEvent(new Event(type,{bubbles:true,cancelable:true})),kind)
    await joinVerifiedStudent(studentPage,room.pin,roster.code)
    await expect(studentPage.getByText('Strict Mode requests browser protection for question content.')).toBeVisible()
    expect((await student.request.get(origin+'/api/integrity/'+room.id)).status()).toBe(401)
    await expectSocketError(await observeSocket(student,room.id,'host'),/unauthorized/)
    await monitor.goto('/integrity/'+room.id)
    await expect(monitor.getByText('Live updates connected')).toBeVisible()
    await hostPage.goto('/host/'+room.id)
    await action('start')
    const input=studentPage.getByLabel('Your answer')
    await expect(input).toBeVisible()
    await input.fill('Wrong answer')
    expect(await copy('input[autocomplete="off"]')).toBe(true)
    await input.fill('Fictional answer 42')
    await expect(studentPage.getByText('Answer saved automatically. You can still edit it.')).toBeVisible()
    expect(await studentPage.locator('[data-quiz-content]').evaluate(el=>getComputedStyle(el).userSelect)).toBe('none')
    await studentPage.locator('[data-quiz-content] h1').click()
    const visibility=(state:'hidden'|'visible')=>studentPage.evaluate((state)=>{
      Object.defineProperty(document,'visibilityState',{ configurable:true,value:state })
      document.dispatchEvent(new Event('visibilitychange'))
    },state)
    await studentPage.evaluate(()=>window.dispatchEvent(new Event('blur')))
    await expect.poll(async()=>(await report()).rows[0].events.some((event)=>event.kind==='blur')).toBe(true)
    await studentPage.evaluate(()=>window.dispatchEvent(new Event('focus')))
    await expect(studentPage.getByText(/The quiz window lost focus/)).toBeVisible()
    expect((await report()).rows[0].exits).toBe(0)
    await visibility('hidden')
    await visibility('hidden')
    await expect(participant.getByText(/Page departures.*1.*Page returns.*0/)).toBeVisible()
    await visibility('visible')
    await expect(studentPage.getByText(/Your quiz page was inactive/)).toBeVisible()
    await expect(participant.getByText(/Page departures.*1.*Page returns.*1/)).toBeVisible()
    await studentPage.screenshot({path:info.outputPath('integrity-return-mobile.png'),fullPage:true})
    await studentPage.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
    await studentPage.evaluate(()=>window.dispatchEvent(new Event('pageshow')))
    await expect(participant.getByText(/Page departures.*2.*Page returns.*2/)).toBeVisible()
    expect(await copy()).toBe(false)
    expect(await copy('[data-quiz-content] h1','cut')).toBe(false)
    expect(await copy('[data-quiz-content] h1','contextmenu')).toBe(false)
    await expect(participant.getByText(/Copy attempts.*2.*Fullscreen exits/)).toBeVisible()
    expect((await report()).rows[0].blockedAttempts).toBe(2)

    const canFullscreen = await studentPage.evaluate(()=>document.fullscreenEnabled)
    if (canFullscreen) {
      await studentPage.evaluate(()=>{
        Object.defineProperty(document,'fullscreenElement',{configurable:true,value:document.documentElement})
        document.dispatchEvent(new Event('fullscreenchange'))
        Object.defineProperty(document,'fullscreenElement',{configurable:true,value:null})
        document.dispatchEvent(new Event('fullscreenchange'))
      })
      await expect(studentPage.getByText(/Fullscreen mode was exited/)).toBeVisible()
      await expect.poll(async()=>(await report()).rows[0].fullscreenExits).toBe(1)
    }
    await student.setOffline(true)
    try {
      await visibility('hidden')
      await studentPage.waitForTimeout(1900)
      await visibility('visible')
      await expect(studentPage.getByText(/Your quiz page was inactive/)).toBeVisible()
    } finally { await student.setOffline(false) }
    await expect.poll(async() => {
      const row = (await report()).rows[0]
      return row.exits >= 3 && row.returns >= 3 && row.incomplete > 0
    },{timeout:15_000}).toBe(true)
    await studentPage.reload()
    await expect(input).toHaveValue('Fictional answer 42')
    await monitor.reload()
    await expect.poll(async() => {
      const row = (await report()).rows[0]
      return row.exits === row.returns && row.exits >= 2
    }).toBe(true)
    await participant.getByText('Review activity',{exact:false}).click()
    expect(await participant.locator('.integrity-episodes li').count()).toBeGreaterThanOrEqual(2)
    await expect(participant.getByText('Copy attempt',{exact:false}).last()).toBeVisible()
    await monitor.screenshot({path:info.outputPath('integrity-live-timeline.png'),fullPage:true})
    await action('reveal')
    await action('next')
    await action('next')

    const firstPuzzleItem = studentPage.locator('[data-puzzle-item]').first()
    await expect(firstPuzzleItem).toBeVisible()
    expect(await firstPuzzleItem.evaluate(el=>el.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:new DataTransfer()})))).toBe(true)
    const startedInOrder=(await firstPuzzleItem.getAttribute('data-puzzle-item'))==='first'
    await studentPage.getByRole('button',{name:'Move item 2 up'}).click()
    if(startedInOrder) await studentPage.getByRole('button',{name:'Move item 2 up'}).click()
    await expect(firstPuzzleItem).toHaveAttribute('data-puzzle-item','first')
    await expect(studentPage.getByText('Answer saved automatically. You can still edit it.')).toBeVisible()
    await action('reveal')
    await action('next')
    await action('next')
    const left=studentPage.getByRole('button',{ name:/^Term one/ })
    await left.click()
    await studentPage.getByRole('button',{ name:/^Meaning blue/ }).click()
    await left.click()
    await studentPage.getByRole('button',{ name:/^Meaning red/ }).click()
    await studentPage.getByRole('button',{ name:/^Term two/ }).click()
    await studentPage.getByRole('button',{ name:/^Meaning blue/ }).click()
    await expect(studentPage.getByText('Answer saved automatically. You can still edit it.')).toBeVisible()
    await action('finish')
    const results=await read<SessionReport>(host.request,'/reports/'+room.id)
    expect(results.rankings[0]).toMatchObject({score:3000,correct:3})
    await expect(monitor.getByRole('heading',{name:'Historical integrity report'})).toBeVisible()
    expect((await report()).rows[0].returns).toBeGreaterThanOrEqual(2)
    await monitor.screenshot({path:info.outputPath('integrity-historical.png'),fullPage:true})

    for(const mode of ['monitoring','off']) {
      const next=await makeRoom(mode)
      await joinVerifiedStudent(studentPage,next.pin,roster.code)
      await action('start',next.id)
      await expect(input).toBeVisible()
      expect(await copy()).toBe(true)
      expect(await copy('[data-quiz-content] h1','contextmenu')).toBe(true)
      if(mode==='monitoring') await expect.poll(async()=>{
        const report=await read<IntegrityReport>(host.request,'/integrity/'+next.id)
        return report.rows[0]?.copies
      }).toBe(1)
      else expect((await read<IntegrityReport>(host.request,'/integrity/'+next.id)).rows).toEqual([])
      await expect(studentPage.getByText('Strict Mode requested browser protection for this content.')).toHaveCount(0)
      await action('finish',next.id)
    }
  } finally { await Promise.all([host.close(),student.close()]) }
})

test('imports all eight CSV question types, exports them and imports them again', async ({ browser }, info) => {
  const teacher = await browser.newContext()
  try {
    await write(teacher.request, '/login', { email: 'teacher@test.invalid', password: lecturerPassword })
    const dashboard = await read<Dashboard>(teacher.request, '/dashboard')
    const course = dashboard.courses[0]
    const base: Question = {
      id: 'csv-baseline', text: 'Fixture prompt', type: 'single', seconds: 20, points: 1000,
      mode: 'speed', shuffle: false, code: '', explanation: '',
      answers: [{ id: 'one', text: 'One', correct: true }, { id: 'two', text: 'Two', correct: false }],
    }
    const create = (title: string) => write<{ id: string }>(teacher.request, '/quizzes', {
      course_id: course.id, title, questions: [base],
    })
    const first = await create('CSV round trip source')
    const second = await create('CSV round trip destination')
    const page = await teacher.newPage()
    async function openImport() {
      await page.getByRole('button', { name: 'Import questions', exact: true }).click()
      return page.getByRole('dialog', { name: 'Import questions' })
    }
    await page.goto('/quizzes/' + first.id + '/edit')
    let dialog = await openImport()
    await dialog.getByLabel('Questions file').setInputFiles({
      name: 'missing-interaction.csv', mimeType: 'text/csv',
      buffer: Buffer.from('question,type\nArrange code,puzzle\n'),
    })
    await dialog.getByRole('button', { name: 'Import questions' }).click()
    await expect(dialog.getByText(/add interaction_json/)).toBeVisible()
    const templateDownload = page.waitForEvent('download')
    await dialog.getByRole('link', { name: 'CSV template' }).click()
    const template = info.outputPath('template.csv')
    await (await templateDownload).saveAs(template)
    await dialog.getByLabel('Questions file').setInputFiles(template)
    await dialog.getByRole('button', { name: 'Import questions' }).click()
    await expect(dialog).toHaveCount(0)
    await expect.poll(async () => (await read<{ questions: Question[] }>(teacher.request, '/quizzes/' + first.id)).questions.length).toBe(9)
    const source = await read<{ questions: Question[] }>(teacher.request, '/quizzes/' + first.id)
    expect(source.questions.slice(1).map((q) => q.type)).toEqual(['single','boolean','multiple','code','poll','puzzle','typed','match'])
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export CSV' }).click()
    const exported = info.outputPath('exported.csv')
    await (await download).saveAs(exported)
    await page.goto('/quizzes/' + second.id + '/edit')
    dialog = await openImport()
    await dialog.getByLabel('Questions file').setInputFiles(exported)
    await dialog.getByRole('button', { name: 'Import questions' }).click()
    await expect(dialog).toHaveCount(0)
    await expect.poll(async () => (await read<{ questions: Question[] }>(teacher.request, '/quizzes/' + second.id)).questions.length).toBe(10)
    const destination = await read<{ questions: Question[] }>(teacher.request, '/quizzes/' + second.id)
    const contents = (q: Question) => [q.type, q.text, q.code, q.points, q.answers.map((a) => [a.id,a.text,a.correct]), q.interaction]
    expect(destination.questions.slice(2).map(contents)).toEqual(source.questions.slice(1).map(contents))
    await page.goto('/quizzes/' + first.id + '/edit')
    const jsonDownload = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export JSON' }).click()
    const json = info.outputPath('exported.json')
    await (await jsonDownload).saveAs(json)
    await page.goto('/quizzes/' + second.id + '/edit')
    dialog = await openImport()
    await dialog.getByLabel('Questions file').setInputFiles(json)
    await dialog.getByRole('button', { name: 'Import questions' }).click()
    await expect(dialog).toHaveCount(0)
    await expect.poll(async () => (await read<{ questions: Question[] }>(teacher.request, '/quizzes/' + second.id)).questions.length).toBe(19)
    const jsonRoundTrip = await read<{ questions: Question[] }>(teacher.request, '/quizzes/' + second.id)
    expect(jsonRoundTrip.questions.slice(11).map(contents)).toEqual(source.questions.slice(1).map(contents))
  } finally { await teacher.close() }
})
