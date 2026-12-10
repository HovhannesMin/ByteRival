import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountLink, emailReady, sendAccountEmail } from '../server/account-email'
import { drainOneAccountMail } from '../server/account-mail-queue'
import { gmailLogoId } from '../server/gmail-email'
import { matchesPassword } from '../server/credentials'
import { openDatabase, passwordHash } from '../server/db'
import { applyLecturer, resendLecturerVerification, verifyLecturerEmail } from '../server/account-lifecycle'
import { beginLearnerRegistration, resendLearnerRegistration, verifyLearnerRegistration } from '../server/learner-registration'
import { studentLogin } from '../server/student-auth'
import { requestStudentRegistration, verifyStudentLink } from '../server/student-registration-links'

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

describe('durable account mail', () => {
  it('queues the challenge and encrypted mail atomically, then resumes a queued job without double sending', async () => {
    vi.stubEnv('NODE_ENV','test')
    vi.stubEnv('PUBLIC_ORIGIN','http://localhost:54321')
    vi.stubEnv('ACCOUNT_EMAIL_QUEUE_KEY','e'.repeat(64))
    const directory=await mkdtemp(join(tmpdir(),'byterival-mail-restart-'))
    const outbox=join(directory,'mail.jsonl')
    vi.stubEnv('QA_EMAIL_OUTBOX',outbox)
    const file=join(directory,'mail.sqlite')
    let db=await openDatabase(file)
    const input={first_name:'Test',last_name:'Mail',email:'restart@example.invalid',password:'Fictional restart password 42'}
    try {
      await requestStudentRegistration(db,input.email,input)
      await expect(readFile(outbox,'utf8')).rejects.toMatchObject({code:'ENOENT'})
      const pending=await db.one<{sealed:string}>('SELECT sealed FROM account_email_delivery')
      expect(pending?.sealed).toBeTruthy()
      expect(pending?.sealed).not.toContain(input.email)
      await db.close()
      db=await openDatabase(file)
      const outcomes=await Promise.all([drainOneAccountMail(db),drainOneAccountMail(db)])
      expect(outcomes.filter(Boolean)).toHaveLength(1)
      const [message]= (await readFile(outbox,'utf8')).trim().split('\n').map(line=>JSON.parse(line) as FixtureMail)
      expect(message.email).toBe(input.email)
      const token=new URLSearchParams(new URL(message.link!).hash.slice(1)).get('token')!
      const password=input.password
      await verifyStudentLink(db,token,password)
      await expect(verifyStudentLink(db,token,password)).rejects.toMatchObject({status:400})
      expect(await db.one('SELECT count(*) AS count FROM account_email_delivery')).toEqual({count:0})
    } finally { await db.close(); await rm(directory,{recursive:true,force:true}) }
  })

  it('does not resend a job whose provider outcome was interrupted', async () => {
    vi.stubEnv('ACCOUNT_EMAIL_QUEUE_KEY','f'.repeat(64))
    await isolatedAccounts(async (db,messages)=>{
      const input={first_name:'Test',last_name:'Interrupted',email:'uncertain@example.invalid',password:'Fictional restart password 42'}
      await requestStudentRegistration(db,input.email,input)
      await db.run('UPDATE account_email_delivery SET started=?',Date.now()-600_000)
      expect(await drainOneAccountMail(db)).toBe(false)
      expect(await messages()).toEqual([])
      expect(await db.one('SELECT count(*) AS count FROM student_registration_links')).toEqual({count:1})
    })
  })
})

describe('account requests and resends', () => {
  it('expires registration links and atomically verifies a replacement only once', async () => {
    await isolatedAccounts(async (db, messages) => {
      const input = { first_name: 'Test', last_name: 'Learner', email: 'link@example.invalid', password: 'Fictional valid password 42' }
      const token = (link: string) => new URLSearchParams(new URL(link).hash.slice(1)).get('token')!
      const received = async (count: number) => vi.waitFor(async () => {
        const mail = await messages()
        expect(mail).toHaveLength(count)
        return token(mail[count - 1].link!)
      })
      await requestStudentRegistration(db, input.email, input)
      const first = await received(1)
      await requestStudentRegistration(db, input.email)
      expect(await messages()).toHaveLength(1)
      await db.run('UPDATE student_registration_links SET created=?,expires=? WHERE email=?',1,2,input.email)
      await expect(verifyStudentLink(db,first,input.password)).rejects.toMatchObject({status:400})
      await requestStudentRegistration(db,input.email,input)
      const second = await received(2)
      await expect(verifyStudentLink(db,second,'wrong password')).rejects.toMatchObject({status:400})
      const outcomes = await Promise.allSettled(Array.from({length:4}, () => verifyStudentLink(db,second,input.password)))
      expect(outcomes.filter(result => result.status === 'fulfilled')).toHaveLength(1)
      expect(await db.one('SELECT count(*) AS count FROM student_accounts')).toMatchObject({count:1})
      expect(await db.one('SELECT count(*) AS count FROM student_registration_links')).toMatchObject({count:0})
      await expect(verifyStudentLink(db,second,input.password)).rejects.toMatchObject({status:400})
      expect(await studentLogin(db,input.email,input.password)).toHaveLength(43)
    })
  })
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
    expect((payload.htmlContent || payload.html)).toContain('/brand/byterival-email-logo.png')
    expect((payload.textContent || payload.text)).toContain(link)
    expect(options?.redirect).toBe('error')
  })
  it('embeds the original logo and preserves the verification link in HTML and plain text', async () => {
    setup()
    for (const [name, value] of Object.entries({ EMAIL_PROVIDER: 'gmail_api', GMAIL_USER: 'fixture@gmail.com',
      GOOGLE_CLIENT_ID: 'fixture-client', GOOGLE_CLIENT_SECRET: 'fixture-secret', GOOGLE_REFRESH_TOKEN: 'fixture-refresh' }))
      vi.stubEnv(name, value)
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ access_token:'fixture-access',expires_in:3600 }))
      .mockResolvedValueOnce(Response.json({ id:'fixture-delivery' }))
    vi.stubGlobal('fetch',send)
    const link = accountLink('/account/verify/student-registration','fixture-link-token')
    await sendAccountEmail('student@example.invalid','student-registration',link,Date.now()+60000)
    const mime = Buffer.from(JSON.parse(String(send.mock.calls[1][1]?.body)).raw,'base64url').toString()
    expect(mime).toContain('multipart/related; type="text/html"')
    expect(mime).toContain('Content-ID: <' + gmailLogoId + '>')
    const body = (type: string) => {
      const part = mime.split('Content-Type: ' + type)[1]
      const encoded = part.split('\r\n\r\n')[1].split('\r\n--')[0]
      return Buffer.from(encoded, 'base64')
    }
    const html = body('text/html; charset=UTF-8').toString()
    expect(html).toContain('src="cid:' + gmailLogoId + '" alt="ByteRival"')
    expect(html).toContain('href="' + link + '"')
    expect(html).toContain('Verify Email Address')
    expect(body('text/plain; charset=UTF-8').toString()).toContain(link)
    expect(body('image/png')).toEqual(await readFile('public/brand/byterival-email-logo.png'))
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
