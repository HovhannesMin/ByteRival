import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import pg from 'pg'
import { leaderboard } from '../server/academy'
import { archivePersonalQuiz, deletePersonalQuiz, listPersonalQuizzes, ownedPersonalQuiz, savePersonalQuiz } from '../server/personal-quizzes'
import { quizGenerationInput, wireToNative } from '../server/learning-quiz-ai'
import { openDatabase, type DB } from '../server/db'
import { Practice, setPracticePermission, setPublicPracticePermission } from '../server/practice'
import { issueActivation, studentLogin, studentSession, type StudentAccount } from '../server/student-auth'
import { completeAcademyActivation, resetAccountPassword } from '../server/account-lifecycle'
import { issueToken } from '../server/account-tokens'
import { hash } from '../server/db'
import { duplicateReport, deleteConfirmedEmptyDuplicate, permanentlyDelete, planImport } from '../server/student-management'
import { monthPeriod, privateBoard } from '../server/student-portal'
import { postgresMigration } from '../server/postgres-sql'
import type { Question } from '../shared/model'
import { GuestPractice, guestSessionMs, setGuestPermission } from '../server/guest-practice'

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
  practice = new Practice(db, () => now, undefined, false)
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
    const expectedMigrations = readdirSync('migrations').filter(name => name.endsWith('.sql')).sort()
    expect((await db.all<{ name: string }>('SELECT name FROM migrations ORDER BY name')).map(row => row.name))
      .toEqual(expectedMigrations)
    expect(await db.all('SELECT id FROM control_owner')).toEqual([])
    expect(await db.one('SELECT name FROM migrations WHERE name=?', '021_student_enrollment.sql')).toBeDefined()
    expect(await db.all('SELECT id FROM organizations')).toEqual([])
    expect(await db.all('SELECT quiz_id FROM quiz_publications')).toEqual([])
    expect(await db.one("SELECT guest_workspace FROM participants WHERE id='legacy-player'")).toEqual({ guest_workspace: 0 })
    expect(await db.all('SELECT quiz_id FROM guest_quiz_permissions')).toEqual([])
    expect(await db.one("SELECT ranking_mode FROM quizzes WHERE id='legacy-quiz'")).toEqual({ ranking_mode: 'speed' })
    expect(await db.one("SELECT ranking_mode FROM games WHERE id='legacy-room'")).toEqual({ ranking_mode: 'speed' })
    expect(await db.one("SELECT rank,shared_rank,score,questions FROM results WHERE game_id='legacy-room'"))
      .toEqual({ rank: 1, shared_rank: null, score: 1000, questions: 1 })
    expect((await leaderboard(db, 'legacy-group')).map(({ id, score, rank }) => ({ id, score, rank })))
      .toEqual([{ id: 'old', score: 1000, rank: 1 }])
    expect(await db.one("SELECT selected,points FROM answers WHERE game_id='legacy-room'")).toEqual({selected:'[]',points:1000})
    expect(await db.one("SELECT title,questions FROM quiz_versions WHERE id='legacy-version'")).toEqual({title:'Old quiz',questions:'[]'})
    const email = 'outside@local.example'
    await expect(issueActivation(db, 'other', 'outside',email)).rejects.toMatchObject({ status: 404 })
    const first = await issueActivation(db, 'teacher', 'outside',email)
    const obsolete = (await db.transaction(() => issueToken(db,'student-activation','outside',email,hash(first.code),60_000)))!
    const second = await issueActivation(db, 'teacher', 'outside',email)
    await expect(completeAcademyActivation(db, obsolete.raw,'fictional-passphrase')).rejects.toMatchObject({ status: 400 })
    const expired = (await db.transaction(() => issueToken(db,'student-activation','outside',email,hash(second.code),-10)))!
    await expect(completeAcademyActivation(db,expired.raw,'fictional-passphrase')).rejects.toMatchObject({status:400})
    const current = (await db.transaction(() => issueToken(db,'student-activation','outside',email,hash(second.code),60_000)))!
    const sessions = await Promise.allSettled([1,2].map(() => completeAcademyActivation(db,current.raw,'fictional-passphrase')))
    const activated = sessions.find((result) => result.status === 'fulfilled')
    expect(sessions.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(activated?.status === 'fulfilled' && (await studentSession(db, activated.value))?.id).toBe('outside')
    const old = await studentLogin(db, 'outside@local.example', 'fictional-passphrase')
    await expect(issueActivation(db,'teacher','outside',email)).rejects.toMatchObject({status:409})
    const account = (await db.one<{password:string}>('SELECT password FROM student_accounts WHERE student_id=?','outside'))!
    const reset = (await db.transaction(() => issueToken(db,'student-reset','outside',email,hash(account.password),60_000)))!
    await expect(resetAccountPassword(db,'lecturer',reset.raw,'different-passphrase')).rejects.toMatchObject({status:400})
    await db.run("UPDATE student_accounts SET email='address-change@local.example' WHERE student_id='outside'")
    await expect(resetAccountPassword(db,'student',reset.raw,'different-passphrase')).rejects.toMatchObject({status:400})
    await db.run("UPDATE student_accounts SET email=? WHERE student_id='outside'",email)
    await resetAccountPassword(db,'student',reset.raw,'different-passphrase')
    await expect(resetAccountPassword(db,'student',reset.raw,'another-passphrase')).rejects.toMatchObject({status:400})
    expect(await studentSession(db, old)).toBeUndefined()
    const expiring = await studentLogin(db,email,'different-passphrase')
    await db.run('UPDATE student_sessions SET expires=? WHERE digest=?',Date.now()-1,hash(expiring))
    expect(await studentSession(db,expiring)).toBeUndefined()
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
    practice = new Practice(db, () => now, undefined, false)
    expect((await practice.state(user('host'), room)).standings?.map((row) => row.correct)).toEqual([3,2])
    expect(await db.all('SELECT * FROM practice_answers WHERE room_id=?', room)).toEqual([])
    expect(await practice.review(user('host'), room)).toEqual(expect.arrayContaining([
      expect.objectContaining({ selected: [], correct: ['one'] }),
    ]))
    expect((await db.all('SELECT * FROM practice_results')).length).toBe(2)
    expect(await leaderboard(db, 'group-a')).toEqual(baseline)
    expect(await leaderboard(db, 'group-a', null, null, 'accuracy')).toEqual(baselineAccuracy)
    const monthlyAccuracy = await privateBoard(db, user('host'), 'group-a', '2026-12', 'accuracy')
    expect(monthlyAccuracy.rows[0]).toMatchObject({ score: 1250, correct: 2, questions: 3, played: 1 })
    expect((await privateBoard(db, user('host'), 'group-a', '2026-12')).rows[0].score).toBe(1250)
    expect((await privateBoard(db, user('host'), 'group-a', '2026-11')).rows).toEqual([])
    await expect(privateBoard(db, user('outside'), 'group-a')).rejects.toMatchObject({status:404})
  })


  it('plays all eight personal question types on the authoritative engine without changing official standings', async () => {
    await db.run("UPDATE student_accounts SET verified_at=? WHERE student_id IN ('host','peer')",now)
    const types = ['single','boolean','multiple','code','poll','puzzle','typed','match'] as const
    const input = quizGenerationInput.parse({topic:'C fundamentals',language:'en',consent:true,difficulty:'mixed',
      kinds:types,count:8,seconds:20,points:1000,explanations:false})
    const choices = ['One','Two','Three','Four']
    const generated = wireToNative({questions:[
      {text:'Choose one.',choices,correct:[0]},
      {text:'One equals one.',truth:true},
      {text:'Pick the first two numbers.',choices,correct:[0,1]},
      {text:'What value is assigned?',choices,correct:[1],code:'int n = 2;',language:'C'},
      {text:'Which number do you like?',choices},
      {text:'Order the three steps.',ordered:['Read','Compute','Print']},
      {text:'Type the number two.',accepted:['2']},
      {text:'Match the names to numbers.',pairs:[{left:'One',right:'1'},{left:'Two',right:'2'}]},
    ]},input)
    const draft = { title:'Original practice',topic:'C',questions:generated }
    const before = await leaderboard(db,'group-a')
    const quiz = await savePersonalQuiz(db,'host',draft)
    expect(await listPersonalQuizzes(db,'host')).toMatchObject([{id:quiz,count:8}])
    await expect(ownedPersonalQuiz(db,'peer',quiz)).rejects.toMatchObject({status:404})

    const engine = new Practice(db,()=>now)
    const room = await engine.createPersonal(user('host'),quiz,'private','classic')
    const lobby = await engine.state(user('host'),room)
    expect(await engine.admission(lobby.pin!)).toMatchObject({kind:'practice',mode:'account'})
    await expect(engine.state(user('peer'),room)).rejects.toMatchObject({status:404})
    await engine.join(user('peer'),lobby.pin!)
    await savePersonalQuiz(db,'host',{...draft,title:'Edited practice'},quiz)
    expect((await engine.state(user('peer'),room)).title).toBe(draft.title)
    await engine.action(user('host'),room,'start',-1)
    for(const [round,q] of generated.entries()){
      const scene = await engine.state(user('host'),room)
      expect(scene.question?.type).toBe(q.type)
      expect(scene.reveal).toBeUndefined()
      const interaction = q.interaction
      const selected = interaction?.kind==='typed' ? [interaction.accepted[0]]
        : interaction?.kind==='puzzle' ? interaction.sequences[0]
          : interaction?.kind==='match' ? interaction.pairs.map(pair=>pair.join(':'))
            : q.type==='poll' ? [q.answers[0].id] : q.answers.filter(a=>a.correct).map(a=>a.id)
      await engine.answer(user('host'),room,q.id,selected,now,{round,revision:1})
      await engine.answer(user('peer'),room,q.id,q.type==='multiple'?selected.slice(0,1):selected,now,{round,revision:1})
      now = scene.deadline!
      const reveal = await engine.state(user('peer'),room)
      if(q.type==='multiple')expect(reveal.reveal?.partial).toMatchObject({selectedCorrect:1,totalCorrect:2,points:500})
      await engine.action(user('host'),room,'next',round)
    }
    expect((await engine.state(user('host'),room)).me).toMatchObject({correct:7,score:7000})
    expect((await engine.state(user('peer'),room)).me).toMatchObject({correct:6,score:6500})
    expect((await engine.state(user('host'),await engine.rematch(user('host'),room))).title).toBe(draft.title)
    await archivePersonalQuiz(db,'host',quiz,true)
    await expect(engine.createPersonal(user('host'),quiz,'solo','classic')).rejects.toMatchObject({status:409})
    await expect(deletePersonalQuiz(db,'host',quiz)).rejects.toMatchObject({status:409})
    expect(await db.all('SELECT * FROM practice_answers WHERE room_id=?',room)).toEqual([])
    expect(await leaderboard(db,'group-a')).toEqual(before)
  })

  it('finalizes editable practice and guest drafts without touching official points', async () => {
    const official = await leaderboard(db, 'group-a')
    const multi: Question = { ...questions[0], type: 'multiple',
      answers: ['a','b','c','d'].map((id) => ({ id, text: id, correct: id !== 'd' })) }
    await db.run("UPDATE quizzes SET questions=? WHERE id='quiz'", JSON.stringify([multi]))
    await setPracticePermission(db, 'teacher', 'quiz', 'group-a', true, true)
    const newPractice = new Practice(db, () => now)
    const room = await newPractice.create(user('host'), { quiz: 'quiz', group: 'group-a', kind: 'private', mode: 'classic' })
    const pin = (await newPractice.state(user('host'), room)).pin!
    await newPractice.join(user('peer'), pin)
    await newPractice.action(user('host'), room, 'start', -1)
    const save = (id: string, selected: string[], revision: number) => newPractice.answer(user(id), room,
      multi.id, selected, now, { round: 0, revision })
    await expect(save('outside', ['a'], 1)).rejects.toMatchObject({ status: 404 })
    await Promise.all([save('host', ['a'], 1), save('peer', ['d'], 1)])
    await save('host', ['a','b'], 2)
    expect(await newPractice.state(user('host'), room)).toMatchObject({ phase: 'question', draft: { selected: ['a','b'] } })
    expect(await db.all('SELECT * FROM practice_answers WHERE room_id=?', room)).toEqual([])
    now += multi.seconds * 1000
    await expect(save('host', ['a','b','c'], 3)).rejects.toMatchObject({ status: 409 })
    await Promise.all([newPractice.advance(), newPractice.state(user('host'), room)])
    expect(await newPractice.state(user('host'), room)).toMatchObject({ phase: 'reveal', me: { score: 667, correct: 0, streak: 0 },
      reveal: { partial: { selectedCorrect: 2, totalCorrect: 3 } } })
    await newPractice.action(user('host'), room, 'next', 0)
    expect(await db.all('SELECT * FROM practice_answers WHERE room_id=?', room)).toEqual([])
    expect(await db.all('SELECT * FROM practice_answer_drafts WHERE room_id=?', room)).toEqual([])
    expect((await newPractice.state(user('host'), room)).me).toMatchObject({ score: 667, questions: 1 })
    await setGuestPermission(db, 'teacher', 'quiz', true)
    const guest = new GuestPractice(db, () => now)
    try {
      const { raw } = guest.open()
      const run = await guest.start(raw, { quiz: 'quiz', mode: 'classic' })
      await guest.answer(raw, run.id, multi.id, ['d'], { round: 0, revision: 1 })
      await guest.answer(raw, run.id, multi.id, ['a','b'], { round: 0, revision: 2 })
      expect(await guest.state(raw, run.id)).toMatchObject({ phase: 'question', metrics: { points: 0, correct: 0 } })
      now += multi.seconds * 1000
      await guest.advance()
      expect(await guest.state(raw, run.id)).toMatchObject({ phase: 'reveal', metrics: { points: 667, correct: 0, partial: 1, incorrect: 0 },
        reveal: { partial: { points: 667 } } })
      await expect(guest.answer(raw, run.id, multi.id, ['a'], { round: 0, revision: 3 })).rejects.toMatchObject({ status: 409 })
      expect((await guest.next(raw, run.id, 0)).phase).toBe('completed')
    } finally { guest.close() }
    expect(await leaderboard(db, 'group-a')).toEqual(official)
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
      if (index === 2) expect((await practice.state(user('host'), level)).me?.stages.map((row) => row.correct)).toEqual([1,0,1])
      await practice.action(user('host'), level, 'next', index)
    }
    expect(await practice.state(user('host'), level)).toMatchObject({ canRetry: false, me: { correct: 2, questions: 3 } })
    await expect(practice.create(user('host'), { ...input, mode: 'classic', retry: level })).rejects.toMatchObject({ status: 409 })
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

  it('authorizes anonymous practice explicitly and keeps registered and official records intact', async () => {
    const guest = new GuestPractice(db, () => now, undefined, false)
    try {
      const { raw } = guest.open()
      const another = guest.open().raw
      const list = () => guest.catalog(raw, { page: 1, topic: 'Numbers' })
      const allTime = await leaderboard(db, 'group-a')
      const month = await privateBoard(db, user('host'), 'group-a', '2026-12', 'accuracy')
      const historical = await db.all('SELECT * FROM results ORDER BY game_id')
      const achievements = await db.all('SELECT * FROM session_achievements')
      await expect(guest.catalog(undefined, { page: 1 })).rejects.toMatchObject({ status: 401 })
      await setPublicPracticePermission(db, 'teacher', 'quiz', true)
      expect((await list()).quizzes).toEqual([])
      await expect(setGuestPermission(db, 'other', 'quiz', true)).rejects.toMatchObject({ status: 404 })
      await setGuestPermission(db, 'teacher', 'quiz', true)
      expect((await list()).quizzes.map((q) => q.id)).toEqual(['quiz'])
      expect((await guest.catalog(raw, { page: 1, search: '%', difficulty: 'hard' })).quizzes).toEqual([])
      for (const status of ['draft', 'archived']) {
        await db.run('UPDATE quizzes SET status=? WHERE id=?', status, 'quiz')
        expect((await list()).quizzes).toEqual([])
        await expect(guest.start(raw, { quiz: 'quiz', mode: 'classic' })).rejects.toMatchObject({ status: 404 })
      }
      await db.run("UPDATE quizzes SET status='published' WHERE id='quiz'")
      await db.run("UPDATE courses SET archived=1 WHERE id='course'")
      expect((await list()).quizzes).toEqual([])
      await db.run("UPDATE courses SET archived=0 WHERE id='course'")
      const classic = await guest.start(raw, { quiz: 'quiz', mode: 'classic' })
      expect(classic.phase).toBe('question')
      expect(classic.reveal).toBeUndefined()
      expect(classic.question?.answers.every((answer) => !('correct' in answer))).toBe(true)
      await expect(guest.state(another, classic.id)).rejects.toMatchObject({ status: 404 })
      await expect(guest.review(raw, classic.id)).rejects.toMatchObject({ status: 403 })
      await expect(guest.start(raw, { quiz: 'quiz', mode: 'lightning', seconds: 6 })).rejects.toMatchObject({ status: 422 })
      const lightning = await guest.start(raw, { quiz: 'quiz', mode: 'lightning', seconds: 5 })
      expect(lightning.deadline).toBe(now + 5000)
      now += 5000
      expect((await guest.state(raw, lightning.id)).phase).toBe('reveal')
      await expect(guest.answer(raw, lightning.id, lightning.question!.id, ['one'])).rejects.toMatchObject({ status: 409 })
      expect((await guest.next(raw, lightning.id, 0)).metrics.unanswered).toBe(1)
      const level = await guest.start(raw, { quiz: 'quiz', mode: 'level' })
      expect(level.progress?.map((row) => row.difficulty)).toEqual(['easy', 'medium', 'hard'])
      expect(level.question?.id).toBe('q-2')
      let state = await guest.start(raw, { quiz: 'quiz', mode: 'neural' })
      for (let i = 0; i < 3; i++) {
        const choice = i === 1 ? 'two' : 'one'
        const answer = await guest.answer(raw, state.id, state.question!.id, [choice])
        if (!('phase' in answer)) throw new Error('Expected a legacy guest reveal')
        expect(answer.reveal?.correct).toEqual(['one'])
        expect(answer.reveal?.yourCorrect).toBe(i !== 1)
        expect(await guest.answer(raw, answer.id, state.question!.id, [choice])).toEqual(answer)
        state = await guest.next(raw, state.id, i)
        expect(await guest.next(raw, state.id, i)).toEqual(state)
      }
      expect(state.phase).toBe('completed')
      expect(state.metrics).toMatchObject({ points: 2000, correct: 2, incorrect: 1, unanswered: 0, accuracy: 67, streak: 1, nodes: [0, 2] })
      expect((await guest.review(raw, state.id)).map((row) => row.solved)).toEqual([true, false, true])
      await expect(guest.review(another, state.id)).rejects.toMatchObject({ status: 404 })
      expect(await db.all('SELECT * FROM results ORDER BY game_id')).toEqual(historical)
      expect(await db.all('SELECT * FROM session_achievements')).toEqual(achievements)
      expect(await db.all('SELECT * FROM practice_results')).toEqual([])
      expect(await leaderboard(db, 'group-a')).toEqual(allTime)
      expect(await privateBoard(db, user('host'), 'group-a', '2026-12', 'accuracy')).toEqual(month)
      const replay = await guest.start(raw, { quiz: state.quiz, mode: state.mode })
      expect(replay.id).not.toBe(state.id)
      expect(replay.metrics.correct).toBe(0)
      await db.run("UPDATE quizzes SET description='Edited' WHERE id='quiz'")
      await expect(guest.state(raw, replay.id)).rejects.toMatchObject({ status: 404 })
      await setGuestPermission(db, 'teacher', 'quiz', false)
      expect((await list()).quizzes).toEqual([])
    } finally { guest.close() }
  })

  it('limits guest resources, gates question media, and expires sessions without database cleanup', async () => {
    const guest = new GuestPractice(db, () => now, { sessions: 3, active: 1 }, false)
    try {
      const media = '/media/18ae1d67-0541-436b-bc74-fb62dfbd5702'
      const withMedia = structuredClone(questions)
      withMedia[1].image = media
      await db.run("UPDATE quizzes SET questions=? WHERE id='quiz'", JSON.stringify(withMedia))
      await setGuestPermission(db, 'teacher', 'quiz', true)
      const [a, b, c] = await Promise.all(Array.from({ length: 3 }, () => Promise.resolve().then(() => guest.open().raw)))
      expect(new Set([a, b, c]).size).toBe(3)
      expect(guest.open(a)).toEqual({ raw: a, created: false })
      expect(() => guest.open()).toThrow('Guest Mode is busy.')
      let state = await guest.start(a, { quiz: 'quiz', mode: 'classic' })
      await expect(guest.start(b, { quiz: 'quiz', mode: 'classic' })).rejects.toMatchObject({ status: 429 })
      expect(await guest.permitsMedia(a, media, 'teacher', state.id)).toBe(false)
      await guest.answer(a, state.id, state.question!.id, ['one'])
      state = await guest.next(a, state.id, 0)
      expect(await guest.permitsMedia(a, media, 'teacher', state.id)).toBe(true)
      expect(await guest.permitsMedia(a, media, 'other', state.id)).toBe(false)
      expect(await guest.permitsMedia(b, media, 'teacher', state.id)).toBe(false)
      await setGuestPermission(db, 'teacher', 'quiz', false)
      expect(await guest.permitsMedia(a, media, 'teacher', state.id)).toBe(false)
      await setGuestPermission(db, 'teacher', 'quiz', true)
      now += 21 * 60_000
      guest.sweep()
      await expect(guest.state(a, state.id)).rejects.toMatchObject({ status: 404 })
      state = await guest.start(b, { quiz: 'quiz', mode: 'classic' })
      for (let i = 0; i < state.total; i++) {
        await guest.answer(b, state.id, state.question!.id, ['one'])
        state = await guest.next(b, state.id, i)
      }
      expect(await guest.start(a, { quiz: 'quiz', mode: 'classic' })).toMatchObject({ phase: 'question' })
      expect(() => { for (let i = 0; i < 121; i++) guest.throttle(c) }).toThrow('Too many guest requests.')
      now += 16 * 60_000
      await expect(guest.review(b, state.id)).rejects.toMatchObject({ status: 404 })
      now += guestSessionMs
      guest.sweep()
      expect(guest.authenticated(a)).toBe(false)
      expect(guest.open(a).created).toBe(true)
      const history = await db.one<{ score: number }>("SELECT score FROM results WHERE game_id='official'")
      expect(history?.score).toBe(1250)
    } finally { guest.close() }
  })

})
