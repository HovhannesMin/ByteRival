import { randomInt } from 'node:crypto'
import { hash, id, Problem, required, token, type DB } from './db'
import { digestStudentPassword, newStudentSession } from './student-auth'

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

export async function registerLearner(db: DB, input: { first_name: string; last_name: string; email: string; password: string }) {
  const password = await digestStudentPassword(input.password)
  return db.transaction(async () => {
    if (await db.one('SELECT 1 FROM student_accounts WHERE email=?', input.email))
      throw new Problem(409, 'This email already has a student account. Sign in to continue.')
    await provisionPublicPractice(db)
    const account = id()
    const name = input.first_name + ' ' + input.last_name
    await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)',
      account, learnerOwner, input.first_name, input.last_name, name, randomInt(20), hash(token()), 0, Date.now())
    await db.run('INSERT INTO student_accounts(student_id,email,password,created) VALUES (?,?,?,?)',
      account, input.email, password, Date.now())
    return newStudentSession(db, account)
  })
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
