import { createHash } from 'node:crypto'
import { addOfficialCourses, officialCourses } from './academy'
import { openDatabase, hash, passwordHash, required, type DB } from './db'
import { GameEngine } from './game'
import { sampleQuestions, sampleTitles } from './sample-questions'
import type { Question } from '../shared/model'

const DEMO = 'demo-lecturer'
const firstNames = [
  'Arpi',
  'Areg',
  'Mane',
  'Narek',
  'Lusin',
  'Levon',
  'Nane',
  'Aram',
  'Mariam',
  'Tigran',
  'Ani',
  'Sona',
  'Arman',
  'Mika',
  'Davit',
  'Meline',
  'Lilit',
  'Hayk',
  'Nune',
  'Anahit',
  'Eva',
  'Vahan',
  'Arevik',
  'Lia',
]
const lastNames = [
  'Cloudvale',
  'Novafox',
  'Mooncraft',
  'Starling',
  'Willowbyte',
  'Brightforge',
  'Skyfield',
  'Silverquill',
  'Sparklane',
  'Emberwood',
  'Glimmerbrook',
  'Northpixel',
  'Sunriver',
  'Inkmeadow',
  'Frostline',
  'Daybright',
  'Mintstone',
  'Bluepeak',
  'Windfern',
  'Stardrift',
  'Snowbeam',
  'Glasswing',
  'Quillbrook',
  'Dawnfield',
]
const week = 7 * 86_400_000
const symbol = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
function studentCode(course: number, group: number, position: number) {
  return `DEMO${symbol[course]}${symbol[group]}PLAY${symbol[position]}X`
}
function noise(...values: number[]) {
  return createHash('sha256').update(values.join(',')).digest().readUInt32BE(0) / 0x100000000
}
export async function seed(db: DB) {
  if (process.env.NODE_ENV === 'production' || process.env.DATABASE_BACKEND === 'postgres')
    throw new Error('Demo data can only be seeded into local SQLite.')
  return (await db.transaction(async () => (await seedRows(db))))
}
async function seedRows(db: DB) {
  if (await db.one('SELECT id FROM lecturers WHERE id=?', DEMO)) {
    await db.run("UPDATE lecturers SET email=?,password=? WHERE id=? AND demo=1 AND email='lecturer@quizarena.local'",
      'lecturer@byterival.local', passwordHash('ByteRival-Demo-2026!'), DEMO)
    return false
  }
  const today = Date.now()
  await db.transaction(async () => {
    await db.run(
      'INSERT INTO lecturers(id,email,name,password,demo) VALUES (?,?,?,?,1)',
      DEMO,
      'lecturer@byterival.local',
      'Alex Morgan',
      passwordHash('ByteRival-Demo-2026!'),
    )
    await addOfficialCourses(db, DEMO)
    for (const [courseIndex, [, , color, art]] of officialCourses.entries()) {
      const course = `${DEMO}-${art}`
      const questions = sampleQuestions[courseIndex].map((line, i): Question => {
        const [text, ...options] = line.split('|')
        return {
          id: `q-${i + 1}`,
          text,
          type: 'single',
          seconds: 20,
          points: 1000,
          mode: 'speed',
          shuffle: true,
          code: '',
          explanation: `✓ ${options[0]}`,
          answers: options.map((answer, j) => ({ id: `a-${j + 1}`, text: answer, correct: j === 0 })),
        }
      })
      await db.run(
        `INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated) VALUES (?,?,?,?,?,NULL,?,'published',?)`,
        `demo-quiz-${courseIndex}`,
        DEMO,
        course,
        sampleTitles[courseIndex],
        'A classroom quiz with Armenian and English questions.',
        JSON.stringify(questions),
        today - courseIndex * 86_400_000,
      )
      if (courseIndex < 3)
        await db.run(
          `INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated) VALUES (?,?,?,?,?,NULL,?,'draft',?)`,
          `demo-draft-${courseIndex}`,
          DEMO,
          course,
          ['Variables & Functions Review', 'Debugging Lab Warm-up', 'Design Systems Check-in'][
            courseIndex
          ],
          'In-class review for the next cohort.',
          JSON.stringify(questions.slice(0, 3)),
          today - courseIndex * 3600_000,
        )
      for (let groupIndex = 0; groupIndex < 2; groupIndex++) {
        const group = `demo-group-${courseIndex}-${groupIndex}`
        await db.run(
          'INSERT INTO groups(id,course_id,name,description,color,icon,start_date) VALUES (?,?,?,?,?,?,?)',
          group,
          course,
          `Group 0${groupIndex + 1}`,
          'A fictional classroom cohort for exploring ByteRival.',
          color,
          ['code', 'rocket', 'layers', 'target', 'sparkles', 'users'][courseIndex],
          new Date(today - 6 * week).toISOString().slice(0, 10),
        )
        for (let position = 0; position < 12; position++) {
          const student = `demo-student-${courseIndex}-${groupIndex}-${position}`
          const first = firstNames[(courseIndex * 3 + groupIndex * 12 + position) % firstNames.length]
          const last = lastNames[(position + courseIndex + groupIndex * 6) % lastNames.length]
          await db.run(
            'INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)',
            student,
            DEMO,
            first,
            last,
            `${first} ${last}`,
            (position + courseIndex * 3 + groupIndex * 6) % 20,
            hash(studentCode(courseIndex, groupIndex, position)),
            0,
            today - 6 * week,
          )
          await db.run('INSERT INTO memberships VALUES (?,?,?,0)', group, student, today - 6 * week)
        }
        await db.run(
          'INSERT INTO assignments VALUES (?,?,?,?,?)',
          `demo-assignment-${courseIndex}-${groupIndex}`,
          group,
          `demo-quiz-${courseIndex}`,
          'Default',
          today - 6 * week,
        )
        for (let series = 0; series < (courseIndex === 0 && groupIndex === 0 ? 3 : 2); series++) {
          await db.run(
            'INSERT INTO assignments VALUES (?,?,?,?,?)',
            `demo-history-${courseIndex}-${groupIndex}-${series}`,
            group,
            `demo-quiz-${courseIndex}`,
            ['Week 1 review', 'Week 2 review', 'Week 3 review'][series],
            today - (3 - series) * week,
          )
        }
      }
    }
  })
  for (const [courseIndex] of officialCourses.entries())
    for (let groupIndex = 0; groupIndex < 2; groupIndex++) {
      for (let series = 0; series < (courseIndex === 0 && groupIndex === 0 ? 3 : 2); series++) {
        let now = today - (3 - series) * week - courseIndex * 48_000_000 - groupIndex * 19_800_000
        const engine = new GameEngine(db, () => now, 3000, false)
        const game = (await engine.create(
          DEMO,
          `demo-history-${courseIndex}-${groupIndex}-${series}`,
          true,
          false,
        ))
        const players = []
        for (let i = 0; i < 10 + ((courseIndex + groupIndex + series) % 3); i++) {
          players.push(await engine.join({ pin: game.pin, code: studentCode(courseIndex, groupIndex, i) }))
        }
        await engine.action(game.id, DEMO, 'start')
        for (let qIndex = 0; qIndex < sampleQuestions[courseIndex].length; qIndex++) {
          now += 3000
          await engine.advance()
          const start = required((await engine.game(game.id))).started!
          const events = players
            .map((p, index) => ({
              p,
              index,
              elapsed:
                1500 + Math.floor(noise(courseIndex, groupIndex, series, qIndex, index, 1) * 15_000),
            }))
            .sort((a, b) => a.elapsed - b.elapsed)
          for (const event of events) {
            now = start + event.elapsed
            const accuracy = 0.45 + (12 - event.index) * 0.038
            const selected =
              noise(courseIndex, groupIndex, series, qIndex, event.index, 2) < accuracy
                ? 1
                : 2 + Math.floor(noise(event.index, series, qIndex) * 3)
            await engine.answer(game.id, event.p.raw, `q-${qIndex + 1}`, [`a-${selected}`])
          }
          now += 650
          await engine.advance()
          await engine.action(game.id, DEMO, 'next')
          await engine.action(game.id, DEMO, 'next')
        }
        await engine.action(game.id, DEMO, 'next')
      }
    }
  return true
}
const db = (await openDatabase())
console.log((await seed(db)) ? 'Fictional demo workspace is ready.' : 'Demo workspace already exists.')
await db.close()
