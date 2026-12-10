import { Problem, type DB } from './db'
import { requireStudentSession, studentToken } from './student-auth'

export async function verifiedLearner(db: DB, cookie?: string) {
  const user = await requireStudentSession(db, studentToken(cookie))
  if (!await db.one('SELECT 1 FROM student_accounts WHERE student_id=? AND verified_at IS NOT NULL', user.id))
    throw new Problem(403, 'Verify your email to use this module.')
  return user
}
