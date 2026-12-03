import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import pg from 'pg'
import { leaderboard } from '../server/academy'
import { openDatabase, type DB } from '../server/db'
import { Practice, setPracticePermission } from '../server/practice'
import { activateStudent, issueActivation, studentLogin, studentSession, type StudentAccount } from '../server/student-auth'
import { duplicateReport, deleteConfirmedEmptyDuplicate, permanentlyDelete, planImport } from '../server/student-management'
import { monthPeriod, privateBoard } from '../server/student-portal'
import { postgresMigration } from '../server/postgres-sql'
import type { Question } from '../shared/model'

const pgMode = process.env.QA_TEST_POSTGRES === '1'
const url = process.env.DATABASE_URL_UNPOOLED
if (pgMode && (!url || new URL(url).hostname !== '127.0.0.1')) throw new Error('Student Universe tests require a loopback PostgreSQL server.')
const previousBackend = process.env.DATABASE_BACKEND
const previousSchema = process.env.PG_SCHEMA
const questions: Question[] = ['medium','hard','easy'].map((difficulty, index) => ({
  id: 'q-' + index, text: 'Choose the number one', type: 'single', seconds: 20, points: 1000,
  mode: 'accuracy', shuffle: true, explanation: 'One is correct.', code: '', topic: 'Numbers',
  difficulty: difficulty as Question['difficulty'],
  answers: [{ id: 'one', correct: true, text: 'One' }, { id: 'two', correct: false, text: 'Two' }],
}))
const user = (id: string): StudentAccount => ({ id, owner: 'teacher', name: id, avatar: 3, email: id + '@local.example', preferences: '{}', digest: '' })
let db: DB
let schema = ''
let folder = ''
let now: number
let practice: Practice
const sqlitePath = () => join(folder, 'fixture.sqlite')
async function migrateLegacy() {
  const files = readdirSync('migrations').filter((file) => file < '011').sort()
  const apply = async (write: (sql: string) => unknown) => {
    await write('CREATE TABLE migrations (name TEXT PRIMARY KEY)')
    for (const file of files) {
      const sql = readFileSync(join('migrations', file), 'utf8')
      await write(pgMode ? postgresMigration(file, sql) : sql)
      await write("INSERT INTO migrations VALUES ('" + file + "')")
    }
    await write("INSERT INTO lecturers(id,email,name,password) VALUES ('legacy','legacy@local.example','Legacy lecturer','fictional')")
    await write("INSERT INTO students VALUES ('old','legacy','Ani','Example','Ani Example',2,'fictional',0,123456)")
    await write("INSERT INTO courses(id,owner,title,color,artwork) VALUES ('legacy-course','legacy','Old course','#38428f','code')")
    await write("INSERT INTO groups(id,course_id,name,color) VALUES ('legacy-group','legacy-course','Old group','#38428f')")
    await write("INSERT INTO memberships VALUES ('legacy-group','old',123456,0)")
    await write("INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated) VALUES ('legacy-quiz','legacy','legacy-course','Old quiz','',NULL,'[]','published',123456)")
    await write("INSERT INTO quiz_versions VALUES ('legacy-version','legacy-quiz','Old quiz','[]',123456)")
    await write("INSERT INTO assignments VALUES ('legacy-assignment','legacy-group','legacy-quiz','Default',123456)")
    await write("INSERT INTO games(id,assignment_id,version_id,pin,phase,ranked,created,updated,completed) VALUES ('legacy-room','legacy-assignment','legacy-version','123456','COMPLETED',1,123456,123457,123457)")
    await write("INSERT INTO participants(id,game_id,student_id,display_name,avatar,token_hash,joined) VALUES ('legacy-player','legacy-room','old','Old player',2,'fictional',123456)")
    await write("INSERT INTO rounds(game_id,question_index,started,deadline) VALUES ('legacy-room',0,123456,123457)")
    await write("INSERT INTO answers VALUES ('legacy-room','legacy-player',0,'[]',1,1000,1)")
    await write("INSERT INTO results(game_id,participant_id,score,correct,correct_time,answered,questions,rank) VALUES ('legacy-room','legacy-player',1000,1,1,1,1,1)")
  }
  if (pgMode) {
    const connection = new pg.Client({ connectionString: url })
    await connection.connect()
    try {
      await connection.query('CREATE SCHEMA ' + schema + ';SET search_path=' + schema)
      await apply((sql) => connection.query(sql))
    } finally { await connection.end() }
  } else {
    const connection = new DatabaseSync(sqlitePath())
    try { await apply((sql) => connection.exec(sql)) }
    finally { connection.close() }
  }
}
const open = () => pgMode ? openDatabase() : openDatabase(sqlitePath())
beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'byterival-universe-test-'))
  schema = 'qa_universe_' + randomUUID().replaceAll('-', '')
  if (pgMode) {
    process.env.DATABASE_BACKEND = 'postgres'
    process.env.PG_SCHEMA = schema
  }
  await migrateLegacy()
  now = Date.parse('2026-11-30T21:00:00Z')
  db = await open()
  practice = new Practice(db, () => now)
  await db.run("INSERT INTO lecturers(id,email,name,password) VALUES ('teacher','staff@local.example','Teacher','fictional'),('other','other@local.example','Other','fictional')")
  await db.run("INSERT INTO courses(id,owner,title,color,artwork) VALUES ('course','teacher','Course','#38428f','code'),('othercourse','other','Other course','#38428f','code')")
  await db.run("INSERT INTO groups(id,course_id,name,color) VALUES ('group-a','course','Group A','#38428f'),('group-b','course','Group B','#38428f')")
  for (const [id, group] of [['host','group-a'],['peer','group-a'],['outside','group-b']]) {
    await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)', id, 'teacher', id, 'Example', id + ' Example', 3, id, 0, now)
    await db.run('INSERT INTO memberships VALUES (?,?,?,0)', group, id, now)
    if (id !== 'outside') {
      await db.run('INSERT INTO student_accounts(student_id,email,password,created) VALUES (?,?,?,?)', id, user(id).email, 'fictional', now)
    }
  }
  await db.run("INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated) VALUES ('quiz','teacher','course','Practice quiz','',NULL,?,'published',?)", JSON.stringify(questions), now)
  await db.run("INSERT INTO quiz_versions VALUES ('official-version','quiz','Practice quiz',?,?)", JSON.stringify(questions), now)
  await db.run("INSERT INTO assignments VALUES ('assignment','group-a','quiz','Default',?)", now)
  await db.run(`INSERT INTO games(id,assignment_id,version_id,pin,phase,ranked,created,updated,completed)
    VALUES ('official','assignment','official-version','999999','COMPLETED',1,?,?,?)`, now - 60_000, now, now)
  await db.run("INSERT INTO participants(id,game_id,student_id,display_name,avatar,token_hash,removed,joined) VALUES ('receiver','official','host','Class player',3,'fictional',0,?)", now)
  await db.run("INSERT INTO results(game_id,participant_id,score,correct,correct_time,answered,questions,rank) VALUES ('official','receiver',1250,2,500,2,3,1)")
})
afterEach(async () => {
  await db?.close()
  if (pgMode) {
    const connection = new pg.Client({ connectionString: url })
    await connection.connect()
    try { await connection.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE') }
    finally { await connection.end() }
  }
  if (previousBackend === undefined) delete process.env.DATABASE_BACKEND
  else process.env.DATABASE_BACKEND = previousBackend
  if (previousSchema === undefined) delete process.env.PG_SCHEMA
  else process.env.PG_SCHEMA = previousSchema
  if (folder) rmSync(folder, { recursive: true, force: true })
})

describe('Student Universe', () => {
  it('keeps the previous schema rows intact, gates account claiming, and invalidates old sessions on assisted reset', async () => {
    expect(await db.one('SELECT first_name,last_name,created FROM students WHERE id=?','old')).toEqual({ first_name: 'Ani', last_name: 'Example', created: 123456 })
    expect(await db.all('SELECT name FROM migrations')).toHaveLength(15)
    expect(await db.one("SELECT ranking_mode FROM quizzes WHERE id='legacy-quiz'")).toEqual({ ranking_mode: 'speed' })
    expect(await db.one("SELECT ranking_mode FROM games WHERE id='legacy-room'")).toEqual({ ranking_mode: 'speed' })
    expect(await db.one("SELECT rank,shared_rank,score,questions FROM results WHERE game_id='legacy-room'"))
      .toEqual({ rank: 1, shared_rank: null, score: 1000, questions: 1 })
    expect((await leaderboard(db, 'legacy-group')).map(({ id, score, rank }) => ({ id, score, rank })))
      .toEqual([{ id: 'old', score: 1000, rank: 1 }])
    expect(await db.one("SELECT selected,points FROM answers WHERE game_id='legacy-room'")).toEqual({selected:'[]',points:1000})
    expect(await db.one("SELECT title,questions FROM quiz_versions WHERE id='legacy-version'")).toEqual({title:'Old quiz',questions:'[]'})
    await expect(issueActivation(db, 'other', 'outside')).rejects.toMatchObject({ status: 404 })
    const first = await issueActivation(db, 'teacher', 'outside')
    const second = await issueActivation(db, 'teacher', 'outside')
    await expect(activateStudent(db, first.code, 'outside@local.example', 'fictional-passphrase')).rejects.toMatchObject({ status: 409 })
    const sessions = await Promise.allSettled([1,2].map(() => activateStudent(db, second.code, 'outside@local.example', 'fictional-passphrase')))
    const activated = sessions.find((result) => result.status === 'fulfilled')
    expect(sessions.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(activated?.status === 'fulfilled' && (await studentSession(db, activated.value))?.id).toBe('outside')
    const old = await studentLogin(db, 'outside@local.example', 'fictional-passphrase')
    const reset = await issueActivation(db, 'teacher', 'outside')
    await activateStudent(db, reset.code, 'outside@local.example', 'different-passphrase')
    expect(await studentSession(db, old)).toBeUndefined()
    await expect(studentLogin(db, 'outside@local.example', 'fictional-passphrase')).rejects.toMatchObject({ status: 401 })
    expect((await db.all('SELECT id FROM students')).length).toBe(4)
  })

  it('protects private rooms, answers, scores, reconnection and rematch against retries', async () => {
    const baseline = await leaderboard(db, 'group-a')
    const baselineAccuracy = await leaderboard(db, 'group-a', null, null, 'accuracy')
    expect(await practice.library(user('host'))).toEqual([])
    await setPracticePermission(db, 'teacher', 'quiz', 'group-a', true, true)
    expect(await practice.library(user('outside'))).toEqual([])
    const room = await practice.create(user('host'), { quiz: 'quiz', group: 'group-a', kind: 'private', mode: 'neural' })
    const pin = (await practice.state(user('host'), room)).pin!
    await expect(practice.join(user('outside'), pin)).rejects.toMatchObject({ status: 404 })
    await expect(practice.state(user('peer'), room)).rejects.toMatchObject({ status: 404 })
    await Promise.all([practice.join(user('peer'), pin), practice.join(user('peer'), pin)])
    await expect(practice.action(user('peer'), room, 'start', -1)).rejects.toMatchObject({ status: 403 })
    await practice.action(user('host'), room, 'start', -1)
    expect((await practice.state(user('host'), room)).question?.answers[0]).not.toHaveProperty('correct')
    await expect(practice.review(user('host'), room)).rejects.toMatchObject({ status: 403 })
    const original = JSON.stringify(questions)
    await db.run("UPDATE quizzes SET questions=? WHERE id='quiz'", JSON.stringify(questions.map((q) => ({ ...q, text: 'Unapproved edit' }))))
    expect(await practice.library(user('host'))).toEqual([])
    expect((await practice.state(user('peer'), room)).question?.text).toBe(questions[0].text)
    for (const [index, q] of questions.entries()) {
      await practice.answer(user('host'), room, q.id, ['one'], now)
      expect(await practice.answer(user('host'), room, q.id, ['one'], now)).toBe(false)
      await expect(practice.answer(user('host'), room, q.id, ['two'], now)).rejects.toMatchObject({ status: 409 })
      await practice.answer(user('peer'), room, q.id, [index === 0 ? 'two' : 'one'], now)
      const state = await practice.state(user('host'), room)
      expect(state.reveal?.correct).toEqual(['one'])
      expect(state.me?.nodes).toEqual(Array.from({ length: index + 1 }, (_, i) => i))
      await practice.action(user('host'), room, 'next', index)
    }
    await expect(practice.rematch(user('host'), room)).rejects.toMatchObject({ status: 404 })
    await db.run("UPDATE quizzes SET questions=? WHERE id='quiz'", original)
    const [a,b] = await Promise.all([practice.rematch(user('host'), room),practice.rematch(user('host'), room)])
    expect(a).toBe(b)
    expect(a).not.toBe(room)
    await expect(practice.rematch(user('peer'), room)).rejects.toMatchObject({ status: 403 })
    await db.close()
    db = await open()
    practice = new Practice(db, () => now)
    expect((await practice.state(user('host'), room)).standings?.map((row) => row.correct)).toEqual([3,2])
    expect((await db.all('SELECT * FROM practice_answers')).length).toBe(6)
    expect((await db.all('SELECT * FROM practice_results')).length).toBe(2)
    expect(await leaderboard(db, 'group-a')).toEqual(baseline)
    expect(await leaderboard(db, 'group-a', null, null, 'accuracy')).toEqual(baselineAccuracy)
    const monthlyAccuracy = await privateBoard(db, user('host'), 'group-a', '2026-12', 'accuracy')
    expect(monthlyAccuracy.rows[0]).toMatchObject({ score: 1250, correct: 2, questions: 3, played: 1 })
    expect((await privateBoard(db, user('host'), 'group-a', '2026-12')).rows[0].score).toBe(1250)
    expect((await privateBoard(db, user('host'), 'group-a', '2026-11')).rows).toEqual([])
    await expect(privateBoard(db, user('outside'), 'group-a')).rejects.toMatchObject({status:404})
  })

  it('uses an authoritative Lightning deadline and Level Up stage order', async () => {
    await setPracticePermission(db, 'teacher', 'quiz', 'group-a', true, false)
    const input = { quiz: 'quiz', group: 'group-a', kind: 'solo' as const }
    const lightning = await practice.create(user('host'), { ...input, mode: 'lightning', seconds: 5 })
    await practice.action(user('host'), lightning, 'start', -1)
    expect((await practice.state(user('host'), lightning)).deadline).toBe(now + 5000)
    now += 5000
    await expect(practice.answer(user('host'), lightning, 'q-0', ['one'], now)).rejects.toMatchObject({ status: 409 })
    expect(await practice.advance()).toContain(lightning)
    expect((await practice.state(user('host'), lightning)).phase).toBe('reveal')
    const level = await practice.create(user('host'), { ...input, mode: 'level' })
    await practice.action(user('host'), level, 'start', -1)
    for (const [index, stage] of ['easy','medium','hard'].entries()) {
      const state = await practice.state(user('host'), level)
      expect(state.difficulty).toBe(stage)
      await practice.answer(user('host'), level, state.question!.id, [index === 1 ? 'two' : 'one'], now)
      await practice.action(user('host'), level, 'next', index)
    }
    expect((await practice.state(user('host'), level)).me?.stages.map((row) => row.correct)).toEqual([1,0,1])
    const retry = await practice.create(user('host'), { ...input, mode: 'classic', retry: level })
    expect((await practice.state(user('host'), retry)).total).toBe(1)
    expect(monthPeriod('2026-12','Asia/Yerevan')[0]).toBe(Date.parse('2026-11-30T20:00:00Z'))
    expect(monthPeriod('2026-03','America/New_York')[1]).toBe(Date.parse('2026-04-01T04:00:00Z'))
  })

  it('keeps name collisions for review, protects historic dependencies and deletes only an explicitly confirmed empty duplicate', async () => {
    const info = { first_name: '  HOST  ', last_name: 'Example' }
    expect((await planImport(db, 'teacher', [info,info,{}, { ...info, student_id: 'host' }])).counts)
      .toEqual({ new: 0, existing: 1, repeated: 1, review: 1, invalid: 1 })
    const conflict = await planImport(db, 'teacher', [
      { first_name: 'A', last_name: 'Example', external_id: 'same' },
      { first_name: 'B', last_name: 'Example', external_id: 'SAME' },
    ])
    expect(conflict.counts.review).toBe(2)
    await db.run("INSERT INTO students VALUES ('empty','teacher','host','Example','Duplicate',2,'unique',1,1234)")
    await db.run("INSERT INTO memberships VALUES ('group-a','empty',?,0)", now)
    const report = await duplicateReport(db, 'teacher')
    expect(report.duplicateGroups).toBe(1)
    expect(report.candidates[0].classification).toBe('name-match-with-protected-activity')
    await expect(permanentlyDelete(db, 'teacher', 'students', 'empty', 'DELETE')).rejects.toMatchObject({ status: 409 })
    await expect(deleteConfirmedEmptyDuplicate(db, 'teacher', 'empty', 'host', 'Approved fictional roster and duplicate evidence')).rejects.toMatchObject({ status: 409 })
    const totals = await leaderboard(db, 'group-a')
    await deleteConfirmedEmptyDuplicate(db, 'teacher', 'host', 'empty', 'Verified same fictional identity through school registry')
    expect(await db.one("SELECT id FROM students WHERE id='empty'")).toBeUndefined()
    expect(await leaderboard(db, 'group-a')).toEqual(totals)
  })
})
