import { hash, Problem, token, type DB } from './db'

export type Purpose = 'lecturer-verification' | 'student-activation' | 'student-reset' | 'lecturer-reset' | 'student-link'
export type AccountToken = { purpose: Purpose; subject: string; recipient: string; payload: string; digest: string; expires: number }

const minute = 60_000
export function verificationAge() {
  return minutes(process.env.EMAIL_VERIFICATION_TOKEN_MINUTES, 1440, 10080)
}
export function registrationCodeAge() {
  return minutes(process.env.STUDENT_REGISTRATION_CODE_MINUTES, 15, 60)
}
export function resetAge() {
  return minutes(process.env.PASSWORD_RESET_TOKEN_MINUTES, 30, 120)
}
function minutes(raw: string | undefined, fallback: number, max: number) {
  if (!raw) return fallback * minute
  const count = Number(raw)
  if (!Number.isInteger(count) || count < 5 || count > max) throw new Problem(503, 'Account email is temporarily unavailable.')
  return count * minute
}

export async function issueToken(db: DB, purpose: Purpose, subject: string, recipient: string, payload: string, lifespan: number) {
  const now = Date.now()
  // The surrounding transaction keeps a request from replacing its own challenge.
  if (await db.one('SELECT 1 FROM account_tokens WHERE purpose=? AND subject=? AND created>? AND expires>?',
    purpose, subject, now - minute, now)) return
  await db.run('DELETE FROM account_tokens WHERE expires<=?', now)
  const raw = token()
  const digest = hash(raw)
  await db.run(`INSERT INTO account_tokens(purpose,subject,recipient,digest,payload,created,expires)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT(purpose,subject) DO UPDATE SET recipient=excluded.recipient,
    digest=excluded.digest,payload=excluded.payload,created=excluded.created,expires=excluded.expires`,
  purpose, subject, recipient, digest, payload, now, now + lifespan)
  return { raw, digest, expires: now + lifespan }
}
export async function findAccountToken(db: DB, purpose: Purpose, raw: string) {
  return db.one<AccountToken>(
    'SELECT purpose,subject,recipient,payload,digest,expires FROM account_tokens WHERE purpose=? AND digest=? AND expires>?',
    purpose, hash(raw), Date.now())
}
export async function consumeAccountToken(db: DB, purpose: Purpose, raw: string) {
  const record = await findAccountToken(db, purpose, raw)
  if (!record) throw new Problem(400, 'This link is invalid, expired, or already used.')
  await db.run('DELETE FROM account_tokens WHERE digest=?', record.digest)
  return record
}
