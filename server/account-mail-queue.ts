import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { accountLink, EmailDeliveryProblem, queueAccountEmail, sendAccountEmail, sendRegistrationCode } from './account-email'
import { type DB } from './db'

type LinkKind = 'student-registration' | 'lecturer-verification' | 'student-activation' | 'student-reset' | 'lecturer-reset'
type Mail = { email: string; expires: number; digest: string; raw: string; kind: LinkKind | 'registration-code' }
const path: Record<LinkKind, string> = {
  'student-registration': '/account/verify/student-registration',
  'lecturer-verification': '/account/verify/lecturer',
  'student-activation': '/account/verify/student',
  'student-reset': '/account/reset/student',
  'lecturer-reset': '/account/reset/lecturer',
}
const lease = 5 * 60_000
type Pending = { id: string; sealed: string; expires: number; attempts: number }

function queueKey() {
  const value = process.env.ACCOUNT_EMAIL_QUEUE_KEY
  if (!value) return undefined
  if (!/^[a-f0-9]{64}$/i.test(value)) throw new Error('Invalid account email queue key.')
  return Buffer.from(value, 'hex')
}
function seal(mail: Mail, key: Buffer) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(mail.digest))
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(mail)), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url')
}
function unseal(pending: Pending, key: Buffer): Mail {
  const value = Buffer.from(pending.sealed, 'base64url')
  const cipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12))
  cipher.setAAD(Buffer.from(pending.id))
  cipher.setAuthTag(value.subarray(12, 28))
  return JSON.parse(Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString('utf8')) as Mail
}
function activeMail(db: DB, mail: Mail) {
  const valid = mail.kind === 'student-registration' ? ['student_registration_links', 'digest']
    : mail.kind === 'registration-code' ? ['student_pending_registrations', 'code'] : ['account_tokens', 'digest']
  return db.one(`SELECT 1 FROM ${valid[0]} WHERE ${valid[1]}=? AND expires>?`, mail.digest, Date.now())
}
async function deliver(db: DB, mail: Mail, retry: boolean) {
  if (!await activeMail(db, mail)) return
  try {
    if (mail.kind === 'registration-code') await sendRegistrationCode(mail.email, mail.raw, mail.expires)
    else await sendAccountEmail(mail.email, mail.kind, accountLink(path[mail.kind], mail.raw), mail.expires)
  } catch (error) {
    const uncertain = error instanceof EmailDeliveryProblem && error.uncertain
    const canRetry = error instanceof EmailDeliveryProblem && error.retryable
    if (mail.kind !== 'student-registration' && mail.kind !== 'registration-code' && !uncertain && !(retry && canRetry))
      await db.run('DELETE FROM account_tokens WHERE digest=?', mail.digest)
    throw error
  }
}

// The caller queues the encrypted job in the same transaction as the challenge.
// The legacy fallback is invoked only after that transaction commits.
export async function prepareAccountMail(db: DB, mail: Mail) {
  const key = queueKey()
  if (!key) return () => {
    if (!queueAccountEmail(() => deliver(db, mail, false)))
      console.warn(JSON.stringify({ event: 'account_email_delivery_capacity' }))
  }
  await db.run(`INSERT INTO account_email_delivery(id,sealed,expires,available) VALUES (?,?,?,?)
    ON CONFLICT(id) DO NOTHING`, mail.digest, seal(mail, key), mail.expires, Date.now())
  return undefined
}

export async function drainOneAccountMail(db: DB, now = Date.now()) {
  const key = queueKey()
  if (!key) return false
  const row = await db.one<Pending>(`SELECT id,sealed,expires,attempts FROM account_email_delivery
    WHERE started IS NULL AND available<=? AND expires>? ORDER BY available,id LIMIT 1`, now, now)
  if (!row || !(await db.run(`UPDATE account_email_delivery SET started=?
    WHERE id=? AND started IS NULL AND available<=? AND expires>?`, now, row.id, now, now)).changes) return false
  try {
    await deliver(db, unseal(row, key), true)
  } catch (error) {
    const delay = 30_000 * 2 ** row.attempts
    if (error instanceof EmailDeliveryProblem && error.retryable && row.attempts < 3 && now + delay < row.expires) {
      await db.run('UPDATE account_email_delivery SET available=?,started=NULL,attempts=attempts+1 WHERE id=?', now + delay, row.id)
      return true
    }
    // A claimed send can have reached the provider before an interruption.
    // An ambiguous job is never sent again automatically.
    console.warn(JSON.stringify({ event: 'account_email_job_not_confirmed' }))
  }
  await db.run('DELETE FROM account_email_delivery WHERE id=?', row.id)
  return true
}

export function startAccountMailWorker(db: DB) {
  if (!queueKey()) return () => Promise.resolve()
  let stopped = false
  let current: Promise<void> | undefined
  let pruneAt = 0
  async function poll() {
    const now = Date.now()
    if (now >= pruneAt) {
      await db.run('DELETE FROM account_email_delivery WHERE expires<=? OR started<=?', now, now - lease)
      pruneAt = now + 60_000
    }
    while (!stopped && await drainOneAccountMail(db)) { /* process pending work in order */ }
  }
  const timer = setInterval(() => {
    current ??= poll().catch(() => console.warn(JSON.stringify({ event: 'account_email_worker_unavailable' })))
      .finally(() => { current = undefined })
  }, 1500)
  timer.unref()
  return async () => {
    stopped = true
    clearInterval(timer)
    await current
  }
}
