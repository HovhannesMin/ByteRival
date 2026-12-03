import { appendFile } from 'node:fs/promises'
import { studentPreviewDatabase } from '../shared/student-preview'
import { Problem } from './db'

const deliveryError = 'Could not send the verification email. Try again shortly.'

export async function sendVerificationEmail(email: string, code: string): Promise<string | undefined> {
  const outbox = process.env.NODE_ENV === 'test' && process.env.QA_EMAIL_OUTBOX
  if (outbox) {
    await appendFile(outbox, JSON.stringify({ email, code }) + '\n', { mode: 0o600 })
    return
  }
  if (process.env.NODE_ENV === 'development' && process.env.BYTERIVAL_LOCAL_EMAIL_PREVIEW === '1'
    && process.env.DATABASE_BACKEND === 'sqlite' && process.env.DATABASE_PATH === studentPreviewDatabase) return code

  const key = process.env.BREVO_API_KEY
  const from = process.env.VERIFICATION_EMAIL_FROM
  if (!key || !from) throw new Problem(503, 'Email verification is temporarily unavailable.')
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
    body: JSON.stringify({
      sender: { email: from, name: 'ByteRival' },
      to: [{ email }],
      subject: 'Your ByteRival verification code / ByteRival-ի հաստատման կոդը',
      htmlContent: '<p>Enter this code to create your ByteRival student account.</p>'
        + '<p>Մուտքագրիր այս կոդը՝ ByteRival-ի ուսանողական հաշիվ ստեղծելու համար։</p>'
        + '<p><strong>' + code + '</strong></p><p>Expires in 15 minutes. / Վավեր է 15 րոպե։</p>',
    }),
  }).catch(() => { throw new Problem(503, deliveryError) })
  await response.body?.cancel().catch(() => undefined)
  if (!response.ok) throw new Problem(503, deliveryError)
}
