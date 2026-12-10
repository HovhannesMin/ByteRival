import { randomInt } from 'node:crypto'
import { hash, id, Problem, required, token, type DB } from './db'
import { digestStudentPassword, newStudentSession } from './student-auth'
import { localVerificationPreview, sendVerificationEmail } from './verification-email'
import { requireAccountEmail } from './account-email'
import { prepareAccountMail } from './account-mail-queue'
import { registrationCodeAge } from './account-tokens'

export const learnerOwner = 'auriqade-independent-learners'
export const publicPracticeGroup = 'auriqade-public-practice'
export const publicPracticeCourse = 'auriqade-public-catalog'

export async function provisionPublicPractice(db: DB) {
  await db.run(`INSERT INTO lecturers(id,email,name,password) VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING`,
    learnerOwner, 'independent-learners@auriqade.invalid', 'Independent learner workspace', 'interactive-login-disabled')
  await db.run(`INSERT INTO courses(id,owner,title,color,artwork) VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING`,
    publicPracticeCourse, learnerOwner, 'Public quiz library', '#6d48ec', 'code')
  await db.run(`INSERT INTO groups(id,course_id,name,color) VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING`,
    publicPracticeGroup, publicPracticeCourse, 'Independent practice', '#6d48ec')
}

const resendCooldown = 60_000
const validChallenge = (raw?: string): raw is string => Boolean(raw && /^[A-Za-z0-9_-]{43}$/.test(raw))
const invalidCode = 'The code is invalid or expired. Request a new code if needed.'

export type Registration = { first_name: string; last_name: string; email: string; password: string }
const registrationCode = () => String(randomInt(100_000_000)).padStart(8, '0')

type PreparedCode = { preview?: true; deliver?: () => void }
async function prepareRegistrationCode(db: DB, email: string, code: string, raw: string, expires: number): Promise<PreparedCode> {
  if (localVerificationPreview()) return { preview: true }
  return { deliver: await prepareAccountMail(db, { email, kind: 'registration-code', digest: hash(raw + ':' + code), raw: code, expires }) }
}

export async function beginLearnerRegistration(db: DB, input: Registration, previous?: string) {
  if (!localVerificationPreview()) requireAccountEmail()
  const raw = token()
  const age = registrationCodeAge()
  const code = registrationCode()
  const password = await digestStudentPassword(input.password)
  const now = Date.now()
  const issued = await db.transaction<(PreparedCode & { raw: string; expires: number }) | undefined>(async () => {
    if (await db.one('SELECT 1 FROM student_accounts WHERE email=?', input.email)) return
    const pending = await db.one<{ challenge: string; expires: number }>(
      'SELECT challenge,expires FROM student_pending_registrations WHERE email=? AND expires>?', input.email, now)
    if (pending) {
      if (!validChallenge(previous) || pending.challenge !== hash(previous)) return
      if (pending.expires > now + age - resendCooldown) return { raw: previous, expires: pending.expires }
    }
    await db.run('DELETE FROM student_pending_registrations WHERE expires<=?', now)
    await db.run(`INSERT INTO student_pending_registrations(email,first_name,last_name,password,challenge,code,expires)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET
        first_name=excluded.first_name,last_name=excluded.last_name,password=excluded.password,
        challenge=excluded.challenge,code=excluded.code,expires=excluded.expires,attempts=5`,
      input.email, input.first_name, input.last_name, password, hash(raw), hash(raw + ':' + code), now + age)
    return { raw, expires: now + age, ...await prepareRegistrationCode(db, input.email, code, raw, now + age) }
  })
  issued?.deliver?.()
  const previewCode = issued?.preview ? await sendVerificationEmail(input.email, code, issued.expires) : undefined
  return { raw: issued?.raw ?? raw, maxAge: age, previewCode }
}

export async function resendLearnerRegistration(db: DB, raw?: string) {
  if (!localVerificationPreview()) requireAccountEmail()
  const age = registrationCodeAge()
  if (!validChallenge(raw)) return { raw: token(), maxAge: age }
  const code = registrationCode()
  const now = Date.now()
  const expires = now + age
  const queued = await db.transaction(async () => {
    const challenge = hash(raw)
    const pending = await db.one<{ email: string; expires: number }>(
      'SELECT email,expires FROM student_pending_registrations WHERE challenge=? AND expires>?', challenge, now)
    if (!pending || pending.expires > now + age - resendCooldown ||
      await db.one('SELECT 1 FROM student_accounts WHERE email=?', pending.email)) return
    await db.run('UPDATE student_pending_registrations SET code=?,expires=?,attempts=5 WHERE challenge=?',
      hash(raw + ':' + code), expires, challenge)
    return { email: pending.email, ...await prepareRegistrationCode(db, pending.email, code, raw, expires) }
  })
  queued?.deliver?.()
  return { raw, maxAge: age, previewCode: queued?.preview ? await sendVerificationEmail(queued.email, code, expires) : undefined }
}

export async function verifyLearnerRegistration(db: DB, raw: string | undefined, code: string) {
  if (!validChallenge(raw)) throw new Problem(400, invalidCode)
  const challenge = hash(raw)
  const result = await db.transaction(async () => {
    const attempt = await db.run(`UPDATE student_pending_registrations
      SET attempts=attempts-1 WHERE challenge=? AND expires>? AND attempts>0`, challenge, Date.now())
    if (!attempt.changes) return
    const input = await db.one<Registration>(
      'SELECT first_name,last_name,email,password FROM student_pending_registrations WHERE challenge=? AND code=?',
      challenge, hash(raw + ':' + code))
    if (!input) return
    await db.run('DELETE FROM student_pending_registrations WHERE challenge=?', challenge)
    if (await db.one('SELECT 1 FROM student_accounts WHERE email=?', input.email)) return null
    return createIndependentAccount(db, input)
  })
  if (!result) throw new Problem(400, invalidCode)
  return result
}

export async function createIndependentAccount(db: DB, input: Registration) {
  await provisionPublicPractice(db)
  const account = id()
  const now = Date.now()
  await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)',
    account, learnerOwner, input.first_name, input.last_name, input.first_name + ' ' + input.last_name, randomInt(20), hash(token()), 0, now)
  await db.run('INSERT INTO student_accounts(student_id,email,password,created,verified_at) VALUES (?,?,?,?,?)',
    account, input.email, input.password, now, now)
  return newStudentSession(db, account)
}

export async function linkLearner(db: DB, owner: string, student: string, account: string) {
  await db.transaction(async () => {
    required(await db.one('SELECT id FROM students WHERE id=? AND owner=? AND archived=0', student, owner), 'Active roster student unavailable.')
    required(await db.one(`SELECT a.student_id FROM student_accounts a JOIN students s ON s.id=a.student_id
      WHERE a.student_id=? AND s.archived=0 AND (s.owner=? OR a.verified_at IS NOT NULL)`, account, learnerOwner), 'Student account ID unavailable.')
    const direct = await db.one('SELECT 1 FROM student_accounts WHERE student_id=?', student)
    if (direct) throw new Problem(409, 'This roster student already has a legacy account.')
    const link = await db.one<{ account_id: string }>('SELECT account_id FROM student_account_links WHERE student_id=?', student)
    if (link?.account_id === account) return
    if (link) throw new Problem(409, 'Remove the previous verification before linking a different account.')
    if (await db.one('SELECT 1 FROM student_account_links WHERE owner=? AND account_id=?', owner, account))
      throw new Problem(409, 'This account is already linked to another student on your roster.')
    await db.run('INSERT INTO student_account_links VALUES (?,?,?,?)', student, account, owner, Date.now())
    await db.run('INSERT INTO audit_logs VALUES (?,?,?,?,?,?)', id(), owner, 'student-account-linked', student, JSON.stringify({ account }), Date.now())
  })
}
export async function unlinkLearner(db: DB, owner: string, student: string) {
  await db.transaction(async () => {
    const result = await db.run('DELETE FROM student_account_links WHERE owner=? AND student_id=?', owner, student)
    if (result.changes) await db.run('INSERT INTO audit_logs VALUES (?,?,?,?,?,?)', id(), owner, 'student-account-unlinked', student, '{}', Date.now())
  })
}
