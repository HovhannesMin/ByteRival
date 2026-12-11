import { type DB } from './db'
import { requireVerifiedStudent } from './personal-quizzes'
import { requireStudentSession, studentToken } from './student-auth'

export async function verifiedLearner(db: DB, cookie?: string) {
  const user = await requireStudentSession(db, studentToken(cookie))
  await requireVerifiedStudent(db, user.id)
  return user
}
