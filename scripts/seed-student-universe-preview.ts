import { existsSync } from 'node:fs'
import { DatabaseSync, backup } from 'node:sqlite'
import { openDatabase, passwordHash } from '../server/db'
import { setPracticePermission, setPublicPracticePermission } from '../server/practice'
import type { Question } from '../shared/model'

import { demoStudent, studentPreviewDatabase as file } from '../shared/student-preview'
if (process.env.NODE_ENV !== 'development' || process.env.DATABASE_BACKEND !== 'sqlite' || process.env.DATABASE_PATH !== file)
  throw new Error('Student Universe fixtures require the named local SQLite preview.')
const legacyPreview = 'data/auriqade-student-universe-preview.sqlite'
if (!existsSync(file) && existsSync(legacyPreview)) {
  const legacy = new DatabaseSync(legacyPreview, { readOnly: true })
  try { await backup(legacy, file) } finally { legacy.close() }
}
const db = await openDatabase(file)
try {
  const owner = 'demo-lecturer'
  const quiz = 'preview-student-universe-quiz'
  const group = 'preview-student-universe-group'
  const course = 'preview-student-universe-course'
  await db.transaction(async () => {
    if (!await db.one('SELECT id FROM courses WHERE id=?', course)) {
      await db.run('INSERT INTO courses(id,owner,title,color,artwork) VALUES (?,?,?,?,?)',
        course, owner, 'Student Universe Practice Lab', '#7750d0', 'code')
      await db.run('INSERT INTO groups(id,course_id,name,color) VALUES (?,?,?,?)', group, course, 'Aurora Preview Group', '#7750d0')
      for (const [index, name] of ['Arpi Aurora', 'Narek Aurora', 'Lusin Aurora', 'Mane Aurora', 'Areg Aurora'].entries()) {
        const student = 'preview-universe-student-' + (index + 1)
        await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)',
          student, owner, name.split(' ')[0], 'Aurora', name, index, student, 0, Date.now())
        await db.run('INSERT INTO memberships VALUES (?,?,?,0)', group, student, Date.now())
      }
      const questions: Question[] = Array.from({ length: 10 }, (_, i) => ({
        id: 'preview-number-' + i, text: 'Which number equals ' + i + ' + 2?', seconds: 20,
        points: 1000, mode: 'accuracy', type: 'single', shuffle: true,
        difficulty: i < 3 ? 'easy' : i < 6 ? 'medium' : 'hard', topic: 'Numbers',
        explanation: 'Adding two gives ' + (i + 2) + '.', code: '',
        answers: [i + 2, i + 1, i + 4, i + 3].map((value, index) => ({ id: 'a-' + index, text: String(value), correct: index === 0 })),
      }))
      await db.run("INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated) VALUES (?,?,?,?,?,NULL,?,'published',?)",
        quiz, owner, course, 'Number Patterns Lab', '', JSON.stringify(questions), Date.now())
      await setPracticePermission(db, owner, quiz, group, true, true)
    }
    await setPublicPracticePermission(db, owner, quiz, true)
    await db.run("UPDATE student_accounts SET email=?,password=? WHERE student_id=? AND email='student@auriqade.local'",
      demoStudent.email, passwordHash(demoStudent.password), demoStudent.id)
    if (!await db.one('SELECT id FROM students WHERE id=?', demoStudent.id)) {
      await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)',
        demoStudent.id, owner, 'Aurora', 'Demo', 'Aurora Demo', 8, demoStudent.id, 0, Date.now())
      await db.run('INSERT INTO memberships VALUES (?,?,?,0)', group, demoStudent.id, Date.now())
      await db.run('INSERT INTO student_accounts(student_id,email,password,created) VALUES (?,?,?,?)',
        demoStudent.id, demoStudent.email, passwordHash(demoStudent.password), Date.now())
    }
  })
} finally { await db.close() }
