import { randomInt } from 'node:crypto'
import { hash, id, Problem, required, token, type DB } from './db'
import { digestStudentPassword, newStudentSession } from './student-auth'
import { sendVerificationEmail } from './verification-email'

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

export const registrationAge = 15 * 60_000
const existingAccount = 'This email already has a student account. Sign in to continue.'
const invalidCode = 'The code is invalid or expired. Request a new code if needed.'

type Registration = { first_name: string; last_name: string; email: string; password: string }
export async function beginLearnerRegistration(db: DB, input: Registration) {
  if (await db.one('SELECT 1 FROM student_accounts WHERE email=?', input.email))
    throw new Problem(409, existingAccount)
  const raw = token()
  const challenge = hash(raw)
  const code = String(randomInt(100_000_000)).padStart(8, '0')
  const password = await digestStudentPassword(input.password)
  await db.transaction(async () => {
    const now = Date.now()
    if (await db.one('SELECT 1 FROM student_accounts WHERE email=?',input.email)) throw new Problem(409,existingAccount)
    if (await db.one('SELECT 1 FROM student_pending_registrations WHERE email=? AND expires>?',input.email,now+registrationAge-60_000))
      throw new Problem(429,'Wait one minute before requesting another verification code.')
    await db.run('DELETE FROM student_pending_registrations WHERE expires<=?', now)
    await db.run(`INSERT INTO student_pending_registrations(email,first_name,last_name,password,challenge,code,expires)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET
        first_name=excluded.first_name,last_name=excluded.last_name,password=excluded.password,
        challenge=excluded.challenge,code=excluded.code,expires=excluded.expires,attempts=5`,
      input.email, input.first_name, input.last_name, password, challenge, hash(raw + ':' + code), now+registrationAge)
  })
  try {
    return { raw, previewCode: await sendVerificationEmail(input.email, code) }
  } catch (error) {
    await db.run('DELETE FROM student_pending_registrations WHERE challenge=?', challenge)
    throw error
  }
}

export async function verifyLearnerRegistration(db: DB, raw: string | undefined, code: string) {
  if (!raw || !/^[A-Za-z0-9_-]{43}$/.test(raw)) throw new Problem(400, invalidCode)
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
    await provisionPublicPractice(db)
    const account = id()
    const name = input.first_name + ' ' + input.last_name
    await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)',
      account, learnerOwner, input.first_name, input.last_name, name, randomInt(20), hash(token()), 0, Date.now())
    const now = Date.now()
    await db.run('INSERT INTO student_accounts(student_id,email,password,created,verified_at) VALUES (?,?,?,?,?)',
      account, input.email, input.password, now, now)
    return newStudentSession(db, account)
  })
  if (result === null) throw new Problem(409, existingAccount)
  if (!result) throw new Problem(400, invalidCode)
  return result
}

export async function linkLearner(db: DB, owner: string, student: string, account: string) {
  await db.transaction(async () => {
    required(await db.one('SELECT id FROM students WHERE id=? AND owner=? AND archived=0', student, owner), 'Active roster student unavailable.')
    required(await db.one(`SELECT a.student_id FROM student_accounts a JOIN students s ON s.id=a.student_id
      WHERE a.student_id=? AND s.owner=? AND s.archived=0`, account, learnerOwner), 'Student account ID unavailable.')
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
