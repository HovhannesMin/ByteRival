import { digestPassword, matchesPassword } from './credentials'
import { parseCookie, stringifySetCookie } from 'cookie'
import type { Response } from 'express'
import { hash, Problem, required, token, type DB } from './db'
import type { StudentGroup, StudentIdentity } from '../shared/practice'

const cookieName = 'qa_student'
const sessionAge = 7 * 86_400_000
const activationAge = 86_400_000
export const digestStudentPassword = digestPassword

type Account = { id: string; owner: string; name: string; avatar: number; email: string; preferences: string }
export type StudentAccount = Account & { digest: string }
export const studentToken = (header?: string) => parseCookie(header ?? '')[cookieName]
export const publicStudent = (row: Account): StudentIdentity => ({
  id: row.id, name: row.name, avatar: row.avatar, email: row.email,
  independent: row.owner === 'auriqade-independent-learners',
  reduceMotion: (JSON.parse(row.preferences) as { reduceMotion?: boolean }).reduceMotion === true,
})
const accounts = `SELECT s.id,s.owner,s.display_name AS name,s.avatar,a.email,a.preferences
  FROM student_accounts a JOIN students s ON s.id=a.student_id JOIN lecturers l ON l.id=s.owner`
const active = `s.archived=0 AND (?=0 OR l.demo=0)
  AND NOT EXISTS (SELECT 1 FROM account_blocks b WHERE b.role='student' AND b.account_id=s.id)`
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
  const valid = await matchesPassword(password, row?.password)
  if (!row || !valid) throw new Problem(401, 'Email or password is incorrect.')
  return db.transaction(async () => {
    if (!await db.one(accounts + ' WHERE s.id=? AND a.password=? AND ' + active, row.id, row.password, production()))
      throw new Problem(401, 'Email or password is incorrect.')
    if (previous) await db.run('DELETE FROM student_sessions WHERE digest=?', hash(previous))
    return newStudentSession(db, row.id)
  })
}
export async function issueActivation(db: DB, owner: string, student: string, recipient: string) {
  return db.transaction(async () => {
    required(await db.one('SELECT id FROM students WHERE id=? AND owner=? AND archived=0', student, owner))
    if (await db.one('SELECT student_id FROM student_accounts WHERE student_id=?', student)
      || await db.one('SELECT student_id FROM student_account_links WHERE student_id=?', student))
      throw new Problem(409, 'This student already has an account. Use password recovery.')
    const raw = token()
    const expires = Date.now() + activationAge
    await db.run(`INSERT INTO student_activations(student_id,digest,expires,recipient) VALUES (?,?,?,?)
      ON CONFLICT(student_id) DO UPDATE SET digest=excluded.digest,expires=excluded.expires,
      recipient=excluded.recipient,revoked=NULL`, student, hash(raw), expires, recipient)
    await db.run("DELETE FROM account_tokens WHERE purpose='student-activation' AND subject=?", student)
    return { code:raw, expires }
  })
}
export async function revokeActivation(db: DB, owner: string, student: string) {
  await db.transaction(async () => {
    required(await db.one('SELECT id FROM students WHERE id=? AND owner=?', student, owner))
    await db.run('UPDATE student_activations SET revoked=? WHERE student_id=? AND revoked IS NULL', Date.now(), student)
    await db.run("DELETE FROM account_tokens WHERE purpose='student-activation' AND subject=?", student)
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
