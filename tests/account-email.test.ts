import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountLink, emailReady, sendAccountEmail } from '../server/account-email'
import { matchesPassword } from '../server/credentials'
import { passwordHash } from '../server/db'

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
