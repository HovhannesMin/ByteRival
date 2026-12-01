import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { parseCookie, stringifySetCookie } from 'cookie'
import type { Response } from 'express'
import { hash, passwordHash, Problem, required, token, type DB } from './db'
import type { StudentGroup, StudentIdentity } from '../shared/practice'

const cookieName = 'qa_student'
const sessionAge = 7 * 86_400_000
const activationAge = 86_400_000
const dummy = passwordHash(token())
const scrypt = promisify(scryptCallback)
export async function digestStudentPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await scrypt(password, salt, 64) as Buffer).toString('hex')
}
async function matchesPassword(password: string, digest: string) {
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(digest)) return false
  const [salt, expected] = digest.split(':')
  return timingSafeEqual(await scrypt(password, salt, 64) as Buffer, Buffer.from(expected, 'hex'))
}

type Account = { id: string; owner: string; name: string; avatar: number; email: string; preferences: string }
export type StudentAccount = Account & { digest: string }
export const studentToken = (header?: string) => parseCookie(header ?? '')[cookieName]
export const publicStudent = (row: Account): StudentIdentity => ({
  id: row.id, name: row.name, avatar: row.avatar, email: row.email,
  reduceMotion: (JSON.parse(row.preferences) as { reduceMotion?: boolean }).reduceMotion === true,
})
const accounts = `SELECT s.id,s.owner,s.display_name AS name,s.avatar,a.email,a.preferences
  FROM student_accounts a JOIN students s ON s.id=a.student_id JOIN lecturers l ON l.id=s.owner`
const active = `s.archived=0 AND (?=0 OR l.demo=0)`
const production = () => Number(process.env.NODE_ENV === 'production')

export async function studentSession(db: DB, raw?: string) {
  if (!raw || !/^[A-Za-z0-9_-]{43}$/.test(raw)) return
  const digest = hash(raw)
  const user = await db.one<Account>(accounts + `
    JOIN student_sessions ss ON ss.student_id=a.student_id
    WHERE ss.digest=? AND ss.expires>? AND ` + active, digest, Date.now(), production())
  if (user) return { ...user, digest }
}
export async function requireStudentSession(db: DB, raw?: string) {
  const user = await studentSession(db, raw)
  if (!user) throw new Problem(401, 'Sign in to your student account.')
  return user
}
export function studentCookie(res: Response, value: string, authenticated: boolean) {
  res.append('Set-Cookie', stringifySetCookie({
    name: cookieName, value, httpOnly: true, secure: Boolean(production()),
    sameSite: 'strict', path: '/', maxAge: authenticated ? sessionAge / 1000 : 0,
  }))
}
export async function newStudentSession(db: DB, student: string) {
  const now = Date.now()
  const raw = token()
  await db.run('DELETE FROM student_sessions WHERE expires<=?', now)
  await db.run('INSERT INTO student_sessions VALUES (?,?,?)', hash(raw), student, now + sessionAge)
  return raw
}
export async function studentLogin(db: DB, email: string, password: string, previous?: string) {
  const row = await db.one<Account & { password: string }>(
    accounts.replace('a.preferences', 'a.preferences,a.password') + ' WHERE a.email=? AND ' + active, email, production())
  const valid = await matchesPassword(password, row?.password ?? dummy)
  if (!row || !valid) throw new Problem(401, 'Email or password is incorrect.')
  return db.transaction(async () => {
    if (!await db.one('SELECT student_id FROM student_accounts WHERE student_id=? AND password=?', row.id, row.password))
      throw new Problem(401, 'Email or password is incorrect.')
    if (previous) await db.run('DELETE FROM student_sessions WHERE digest=?', hash(previous))
    return newStudentSession(db, row.id)
  })
}
export async function issueActivation(db: DB, owner: string, student: string) {
  return db.transaction(async () => {
    required(await db.one('SELECT id FROM students WHERE id=? AND owner=? AND archived=0', student, owner))
    const raw = token()
    const expires = Date.now() + activationAge
    await db.run(`INSERT INTO student_activations VALUES (?,?,?) ON CONFLICT(student_id)
      DO UPDATE SET digest=excluded.digest,expires=excluded.expires`, student, hash(raw), expires)
    return { code: raw, expires }
  })
}
export async function activateStudent(db: DB, code: string, email: string, password: string) {
  const digest = hash(code)
  const lookup = `SELECT a.student_id,s.owner,c.email FROM student_activations a
    JOIN students s ON s.id=a.student_id JOIN lecturers l ON l.id=s.owner
    LEFT JOIN student_accounts c ON c.student_id=s.id
    WHERE a.digest=? AND a.expires>? AND ` + active
  const read = () => db.one<{ student_id: string; owner: string; email: string | null }>(lookup, digest, Date.now(), production())
  if (!await read()) throw new Problem(409, 'This invitation is invalid, expired, or already used.')
  const passwordDigest = await digestStudentPassword(password)
  return db.transaction(async () => {
    const invite = await read()
    if (!invite) throw new Problem(409, 'This invitation is invalid, expired, or already used.')
    if (invite.email && invite.email !== email) throw new Problem(422, 'Use the email already associated with this account.')
    if (await db.one('SELECT 1 FROM student_accounts WHERE email=? AND student_id<>?', email, invite.student_id))
      throw new Problem(409, 'This email is already in use.')
    await db.run(`INSERT INTO student_accounts(student_id,email,password,created) VALUES (?,?,?,?)
      ON CONFLICT(student_id) DO UPDATE SET password=excluded.password`, invite.student_id, email, passwordDigest, Date.now())
    await db.run('DELETE FROM student_activations WHERE digest=?', digest)
    await db.run('DELETE FROM student_sessions WHERE student_id=?', invite.student_id)
    await db.run('INSERT INTO audit_logs VALUES (?,?,?,?,?,?)', token(), invite.owner, 'student-account-activated', invite.student_id, '{}', Date.now())
    return newStudentSession(db, invite.student_id)
  })
}
export async function changeStudentPassword(db: DB, user: StudentAccount, current: string, password: string) {
  const row = required(await db.one<{ password: string }>('SELECT password FROM student_accounts WHERE student_id=?', user.id))
  if (!await matchesPassword(current, row.password)) throw new Problem(403, 'Current password is incorrect.')
  const digest = await digestStudentPassword(password)
  return db.transaction(async () => {
    if (!(await db.run('UPDATE student_accounts SET password=? WHERE student_id=? AND password=?',
      digest, user.id, row.password)).changes) throw new Problem(409, 'Your password has already changed.')
    await db.run('DELETE FROM student_activations WHERE student_id=?', user.id)
    await db.run('DELETE FROM student_sessions WHERE student_id=?', user.id)
    return newStudentSession(db, user.id)
  })
}
export async function studentGroups(db: DB, account: string) {
  return db.all<StudentGroup & { rosterId: string }>(`SELECT g.id,g.name,g.timezone,c.title AS course,m.student_id AS "rosterId" FROM memberships m
    JOIN groups g ON g.id=m.group_id JOIN courses c ON c.id=g.course_id JOIN students s ON s.id=m.student_id AND s.owner=c.owner
    WHERE (m.student_id=? OR EXISTS (SELECT 1 FROM student_account_links l
      WHERE l.account_id=? AND l.student_id=m.student_id AND l.owner=c.owner))
      AND s.archived=0 AND m.archived=0 AND g.archived=0 AND c.archived=0
    ORDER BY c.title,g.name`, account, account)
}
