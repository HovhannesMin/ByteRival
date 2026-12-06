import { id, openDatabase, required } from '../server/db'
import { GameEngine } from '../server/game'
import { setGuestPermission } from '../server/guest-practice'
import { setPublicPracticePermission } from '../server/practice'
import type { Question } from '../shared/model'

if (process.env.NODE_ENV !== 'development' || process.env.DATABASE_BACKEND !== 'sqlite' ||
    process.env.BYTERIVAL_AUTH_LOCAL_FIXTURE !== '1' || !process.env.DATABASE_PATH?.includes('byterival-auth-review.'))
  throw new Error('Start the isolated editable-answer preview first.')

const db = await openDatabase()
try {
  const owner = required(await db.one<{ id: string }>('SELECT id FROM lecturers WHERE email=?', 'owner@byterival-preview.invalid')).id
  const course = required(await db.one<{ id: string }>('SELECT id FROM courses WHERE owner=? ORDER BY title LIMIT 1', owner)).id
  const group = id(), quiz = id(), assignment = id()
  const common = { points: 1000, seconds: 30, mode: 'accuracy' as const, shuffle: true, code: '', explanation: '' }
  const questions: Question[] = [{
    ...common, id: 'preview-multiple', type: 'multiple', text: 'Which numbers are prime?',
    answers: [2, 3, 5, 9].map((value) => ({ id: String(value), text: String(value), correct: value !== 9 })),
  }, {
    ...common, id: 'preview-typed', type: 'typed', text: 'Type the three-letter abbreviation for Structured Query Language.',
    answers: [], interaction: { kind: 'typed', accepted: ['SQL'], caseSensitive: false, collapseSpaces: true },
  }, {
    ...common, id: 'preview-poll', type: 'poll', points: 0, text: 'What would you like to practice next?',
    answers: ['Databases', 'Networks'].map((text, i) => ({ id: 'poll-' + i, text, correct: false })),
  }]
  await db.transaction(async () => {
    await db.run('INSERT INTO groups(id,course_id,name,color) VALUES (?,?,?,?)', group, course, 'Fictional answer-editing group', '#6655bb')
    await db.run("INSERT INTO quizzes(id,owner,course_id,title,description,questions,status,updated) VALUES (?,?,?,?,?,?,'published',?)",
      quiz, owner, course, 'Editable answers demo', 'A fictional quiz for testing answer changes and partial points.', JSON.stringify(questions), Date.now())
    await db.run('INSERT INTO assignments VALUES (?,?,?,?,?)', assignment, group, quiz, 'Local demo', Date.now())
    await setGuestPermission(db, owner, quiz, true)
    await setPublicPracticePermission(db, owner, quiz, true)
  })
  const game = await new GameEngine(db).create(owner, assignment, false, true, undefined, 'off', false, { rankingMode: 'accuracy' })
  const url = 'http://localhost:' + process.env.WEB_PORT
  console.log('Lecturer room: ' + url + '/host/' + game.id)
  console.log('Guest PIN: ' + url + '/join?pin=' + game.pin + '&guest=1')
} finally { await db.close() }
