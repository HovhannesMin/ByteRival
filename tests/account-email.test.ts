import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountLink, emailReady, sendAccountEmail } from '../server/account-email'
import { matchesPassword } from '../server/credentials'
import { openDatabase, passwordHash } from '../server/db'
import { applyLecturer, resendLecturerVerification, verifyLecturerEmail } from '../server/account-lifecycle'
import { beginLearnerRegistration, resendLearnerRegistration, verifyLearnerRegistration } from '../server/learner-registration'
import { studentLogin } from '../server/student-auth'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
function setup(provider?: string) {
  for (const name of ['EMAIL_PROVIDER','BREVO_API_KEY','RESEND_API_KEY','EMAIL_FROM',
    'VERIFICATION_EMAIL_FROM','EMAIL_REPLY_TO','QA_EMAIL_OUTBOX'])
    vi.stubEnv(name,undefined)
  vi.stubEnv('NODE_ENV','production')
  vi.stubEnv('PUBLIC_ORIGIN','https://fixture.example')
  if (provider) {
    vi.stubEnv('EMAIL_PROVIDER',provider)
    vi.stubEnv('EMAIL_FROM','sender@fixture.example')
    vi.stubEnv(provider==='brevo'?'BREVO_API_KEY':'RESEND_API_KEY','fictional-local-key')
  }
}

async function isolatedAccounts(run: (db: Awaited<ReturnType<typeof openDatabase>>, messages: () => Promise<FixtureMail[]>) => Promise<void>) {
  setup()
  vi.stubEnv('NODE_ENV', 'test')
  vi.stubEnv('BYTERIVAL_LECTURER_APPLICATIONS', '1')
  const folder = await mkdtemp(join(tmpdir(), 'byterival-auth-test-'))
  const outbox = join(folder, 'mail.jsonl')
  vi.stubEnv('QA_EMAIL_OUTBOX', outbox)
  const db = await openDatabase(':memory:')
  try {
    await run(db, async () => (await readFile(outbox, 'utf8').catch(() => '')).trim().split('\n')
      .filter(Boolean).map(line => JSON.parse(line) as FixtureMail))
  } finally { await db.close(); await rm(folder,{recursive:true,force:true}) }
}

type FixtureMail = { email: string; kind: string; code?: string; link?: string }

describe('account requests and resends', () => {
  it('resends an independent student code only to its bound address and keeps existing logins working', async () => {
    await isolatedAccounts(async (db, messages) => {
      const input = { first_name: 'Test', last_name: 'Student', email: 'student@example.invalid', password: 'Fictional valid password 42' }
      const started = await beginLearnerRegistration(db, input)
      const first = await vi.waitFor(async () => {
        const [message] = await messages()
        expect(message?.email).toBe(input.email)
        return message.code!
      })
      await resendLearnerRegistration(db, started.raw)
      expect(await messages()).toHaveLength(1)
      const newBrowser = await beginLearnerRegistration(db, input)
      expect(newBrowser.raw).not.toBe(started.raw)
      await expect(verifyLearnerRegistration(db, newBrowser.raw, first)).rejects.toMatchObject({ status: 400 })
      await db.run('UPDATE student_pending_registrations SET expires=expires-61000 WHERE email=?', input.email)
      await resendLearnerRegistration(db, started.raw)
      const second = await vi.waitFor(async () => {
        const mail = await messages()
        expect(mail).toHaveLength(2)
        return mail[1].code!
      })
      if (second !== first) await expect(verifyLearnerRegistration(db, started.raw, first)).rejects.toMatchObject({ status: 400 })
      await verifyLearnerRegistration(db, started.raw, second)
      await expect(verifyLearnerRegistration(db, started.raw, second)).rejects.toMatchObject({ status: 400 })
      const registered = await beginLearnerRegistration(db, input)
      await resendLearnerRegistration(db, registered.raw)
      expect(await messages()).toHaveLength(2)
      expect(await db.one('SELECT count(*) AS count FROM student_accounts')).toMatchObject({ count: 1 })
      vi.stubEnv('QA_EMAIL_OUTBOX',undefined)
      expect(emailReady()).toBe(false)
      expect(await studentLogin(db, input.email, input.password)).toHaveLength(43)
    })
  })
  it('resends a lecturer link after the cooldown without changing the application password', async () => {
    await isolatedAccounts(async (db, messages) => {
      const input = { first_name: 'Test', last_name: 'Lecturer', organization: '', email: 'lecturer@example.invalid',
        password: 'Fictional valid password 42' }
      const token = (link: string) => new URLSearchParams(new URL(link).hash.slice(1)).get('token')!
      await applyLecturer(db, input)
      const first = await vi.waitFor(async () => {
        const [message] = await messages()
        expect(message?.kind).toBe('lecturer-verification')
        return token(message.link!)
      })
      await resendLecturerVerification(db, input.email)
      await resendLecturerVerification(db, 'absent@example.invalid')
      expect(await messages()).toHaveLength(1)
      await db.run("UPDATE account_tokens SET created=created-61000 WHERE purpose='lecturer-verification' AND subject=?", input.email)
      await resendLecturerVerification(db, input.email)
      const second = await vi.waitFor(async () => {
        const mail = await messages()
        expect(mail).toHaveLength(2)
        return token(mail[1].link!)
      })
      await expect(verifyLecturerEmail(db, first, input.password)).rejects.toMatchObject({ status: 400 })
      await verifyLecturerEmail(db, second, input.password)
      await expect(verifyLecturerEmail(db, second, input.password)).rejects.toMatchObject({ status: 400 })
      expect(await db.one('SELECT status FROM lecturer_applications WHERE email=?', input.email)).toMatchObject({ status: 'pending' })
    })
  })
})

describe('account email configuration', () => {
  it('requires configured email in production even when mock outbox variables exist', async () => {
    setup()
    vi.stubEnv('QA_EMAIL_OUTBOX','/fictional/invalid-path')
    vi.stubEnv('BYTERIVAL_AUTH_LOCAL_FIXTURE','1')
    expect(emailReady()).toBe(false)
    await expect(sendAccountEmail('student@fixture.example','student-reset')).rejects.toMatchObject({status:503})
  })
  it.each(['brevo','resend'])('sends branded text and HTML through the %s adapter', async (provider) => {
    setup(provider)
    const send = vi.fn(async (..._request:Parameters<typeof fetch>) => new Response(null,{ status:201 }))
    vi.stubGlobal('fetch',send)
    const link = accountLink('/account/reset/student','fictional-fragment-token')
    expect(link).toBe('https://fixture.example/account/reset/student#token=fictional-fragment-token')
    await sendAccountEmail('student@fixture.example','student-reset',link,Date.now()+60000)
    const [url,options] = send.mock.calls[0]
    expect(String(url)).toMatch(provider==='brevo' ? /api\.brevo\.com/ : /api\.resend\.com/)
    const payload = JSON.parse(String(options?.body))
    expect((payload.htmlContent || payload.html)).toContain('/brand/byterival-icon-192.png')
    expect((payload.textContent || payload.text)).toContain(link)
    expect(options?.redirect).toBe('error')
  })
  it('fails closed on provider rejection and an invalid public origin', async () => {
    setup('brevo')
    vi.stubGlobal('fetch',vi.fn(async () => new Response(null,{ status:403 })))
    await expect(sendAccountEmail('student@fixture.example','lecturer-verification')).rejects.toMatchObject({
      status:503,message:'Could not send the email. Try again shortly.',
    })
    vi.stubEnv('PUBLIC_ORIGIN','http://fixture.example')
    expect(emailReady()).toBe(false)
    expect(() => accountLink('/account/verify/lecturer','token')).toThrow()
  })
  it('authenticates existing salted scrypt digests and safely rejects malformed digests', async () => {
    const digest = passwordHash('Local fictional password 42')
    expect(await matchesPassword('Local fictional password 42',digest)).toBe(true)
    expect(await matchesPassword('Different password',digest)).toBe(false)
    expect(await matchesPassword('Local fictional password 42','invalid-legacy-digest')).toBe(false)
  })
})
