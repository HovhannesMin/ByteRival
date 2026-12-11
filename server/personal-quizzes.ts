import { z } from 'zod'
import { questionAssets, quizIssue, quizSchema } from '../shared/model'
import { id, Problem, required, type DB } from './db'
import { learnerOwner, provisionPublicPractice, publicPracticeCourse } from './learner-registration'

export const personalQuizInput = z.strictObject({
  title: quizSchema.shape.title.max(120),
  topic: z.string().trim().max(100),
  questions: quizSchema.shape.questions
    .refine(questions => questions.length >= 1 && questions.length <= 60, 'Include 1 to 60 questions.')
    .refine(questions => questions.every(q => !q.source && !questionAssets(q).some(Boolean)),
      'Personal quiz questions cannot reference workspace media or sources.'),
})
type Draft = z.infer<typeof personalQuizInput>
type PersonalQuiz = { id: string; title: string; topic: string; questions: string; archived: number; updated: number; used: number }
const library = `SELECT q.id,q.title,q.description AS topic,p.archived,q.updated,p.question_count AS count,
  CASE WHEN EXISTS (SELECT 1 FROM quiz_versions v JOIN practice_rooms r ON r.version_id=v.id WHERE v.quiz_id=q.id)
  THEN 1 ELSE 0 END AS used
  FROM personal_quizzes p JOIN quizzes q ON q.id=p.quiz_id
  WHERE p.student_id=? AND q.owner=? AND q.status='draft'`

export async function requireVerifiedStudent(db: DB, student: string) {
  if (!await db.one('SELECT 1 FROM student_accounts WHERE student_id=? AND verified_at IS NOT NULL', student))
    throw new Problem(403, 'Verify your email to use this module.')
}

export async function listPersonalQuizzes(db: DB, student: string) {
  return db.all<Omit<PersonalQuiz,'questions'> & { count: number }>(library + ' ORDER BY p.archived,q.updated DESC,q.id', student, learnerOwner)
}

export async function ownedPersonalQuiz(db: DB, student: string, key: string) {
  return required(await db.one<PersonalQuiz>(library.replace('SELECT q.id','SELECT q.questions,q.id') + ' AND q.id=?', student, learnerOwner, key), 'Personal quiz not found.')
}

export async function savePersonalQuiz(db: DB, student: string, draft: Draft, quizId?: string) {
  const issue = quizIssue(draft)
  if (issue) throw new Problem(422, issue)
  const questions = JSON.stringify(draft.questions)
  if (Buffer.byteLength(questions) > 320_000) throw new Problem(413, 'This quiz is too large.')
  return db.transaction(async () => {
    const now = Date.now()
    if (quizId) {
      const quiz = await ownedPersonalQuiz(db, student, quizId)
      if (quiz.archived) throw new Problem(409, 'Restore this quiz before editing it.')
      await db.run('UPDATE quizzes SET title=?,description=?,questions=?,updated=? WHERE id=?',
        draft.title,draft.topic,questions,now,quizId)
      await db.run('UPDATE personal_quizzes SET question_count=? WHERE quiz_id=?',draft.questions.length,quizId)
      return quizId
    }
    const count = await db.one<{ total: number }>('SELECT count(*) AS total FROM personal_quizzes WHERE student_id=?', student)
    if ((count?.total ?? 0) >= 100) throw new Problem(409, 'Your personal library is full. Delete an unused quiz first.')
    await provisionPublicPractice(db)
    const key = id()
    await db.run(`INSERT INTO quizzes (id,owner,course_id,title,description,questions,status,updated)
      VALUES (?,?,?,?,?,?,'draft',?)`, key,learnerOwner,publicPracticeCourse,draft.title,draft.topic,questions,now)
    await db.run('INSERT INTO personal_quizzes (quiz_id,student_id,question_count,created) VALUES (?,?,?,?)', key,student,draft.questions.length,now)
    return key
  })
}

export async function duplicatePersonalQuiz(db: DB, student: string, key: string) {
  const quiz = await ownedPersonalQuiz(db, student, key)
  return savePersonalQuiz(db, student, personalQuizInput.parse({
    title: (quiz.title.slice(0,110) + ' (copy)').slice(0,120), topic: quiz.topic, questions: JSON.parse(quiz.questions),
  }))
}

export async function archivePersonalQuiz(db: DB, student: string, key: string, archived: boolean) {
  await db.transaction(async () => {
    await ownedPersonalQuiz(db, student, key)
    await db.run('UPDATE personal_quizzes SET archived=? WHERE quiz_id=?', Number(archived),key)
  })
}

export async function deletePersonalQuiz(db: DB, student: string, key: string) {
  await db.transaction(async () => {
    const quiz = await ownedPersonalQuiz(db, student, key)
    if (quiz.used) throw new Problem(409, 'Archive quizzes that have practice history.')
    await db.run('DELETE FROM quiz_versions WHERE quiz_id=?',key)
    await db.run('DELETE FROM personal_quizzes WHERE quiz_id=?',key)
    await db.run('DELETE FROM quizzes WHERE id=? AND owner=?',key,learnerOwner)
  })
}
