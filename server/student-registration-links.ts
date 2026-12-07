import { accountLink, queueAccountEmail, requireAccountEmail, sendAccountEmail } from './account-email'
import { verificationAge } from './account-tokens'
import { digestPassword, matchesPassword } from './credentials'
import { hash, Problem, token, type DB } from './db'
import { createIndependentAccount, type Registration } from './learner-registration'

const invalid = 'This link or the registration password is invalid or expired.'
type Pending = Registration & { digest: string; created: number; expires: number }

function enqueue(email: string, raw: string, expires: number) {
  if (!queueAccountEmail(() => sendAccountEmail(email, 'student-registration',
    accountLink('/account/verify/student-registration', raw), expires)))
    console.warn(JSON.stringify({ event: 'account_email_delivery_capacity' }))
}

export async function requestStudentRegistration(db: DB, email: string, input?: Registration) {
  requireAccountEmail()
  const password = input && await digestPassword(input.password)
  const raw = token()
  const now = Date.now()
  const expires = now + verificationAge()
  const issued = await db.transaction(async () => {
    if (await db.one('SELECT 1 FROM student_accounts WHERE email=?', email)) return false
    const previous = await db.one<Pending>('SELECT * FROM student_registration_links WHERE email=?', email)
    if (previous && previous.created > now - 60_000) return false
    if (!input || !password) {
      if (!previous || previous.expires <= now) return false
      await db.run('UPDATE student_registration_links SET digest=?,created=?,expires=? WHERE email=?', hash(raw), now, expires, email)
    } else {
      await db.run('DELETE FROM student_registration_links WHERE expires<=?', now)
      await db.run(`INSERT INTO student_registration_links(email,first_name,last_name,password,digest,created,expires)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET first_name=excluded.first_name,last_name=excluded.last_name,
        password=excluded.password,digest=excluded.digest,created=excluded.created,expires=excluded.expires`,
      email, input.first_name, input.last_name, password, hash(raw), now, expires)
    }
    return true
  })
  if (issued) enqueue(email, raw, expires)
}

export async function verifyStudentLink(db: DB, raw: string, password: string) {
  const digest = hash(raw)
  const pending = await db.one<Pending>('SELECT * FROM student_registration_links WHERE digest=? AND expires>?', digest, Date.now())
  if (!await matchesPassword(password, pending?.password) || !pending) throw new Problem(400, invalid)
  return db.transaction(async () => {
    const used = await db.run('DELETE FROM student_registration_links WHERE digest=? AND expires>? AND password=?',
      digest, Date.now(), pending.password)
    if (!used.changes || await db.one('SELECT 1 FROM student_accounts WHERE email=?', pending.email)) throw new Problem(400, invalid)
    return createIndependentAccount(db, pending)
  })
}
