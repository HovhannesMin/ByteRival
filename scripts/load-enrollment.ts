import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { hash, openDatabase, required } from '../server/db'
import { requestEnrollment, reviewEnrollment } from '../server/enrollment'
import { GameEngine } from '../server/game'
import { setupLoadMetrics } from '../server/load-metrics'
import { setGroupDiscovery } from '../server/organizations'
import { manageOrganization, setLecturerAssignment } from '../server/control-data'
import { studentLogin, studentSession } from '../server/student-auth'
import { createStudentLive, setStudentLivePermission } from '../server/student-live'
import { requestStudentRegistration, verifyStudentLink } from '../server/student-registration-links'
import type { Question } from '../shared/model'

const url = new URL(process.env.DATABASE_URL_UNPOOLED ?? 'postgresql://invalid')
assert(process.env.NODE_ENV === 'test' && url.protocol === 'postgresql:' && url.hostname === '127.0.0.1' &&
  url.pathname === '/quizarena_loadtest' && !url.search && !url.hash, 'Use the disposable loopback PostgreSQL database.')
const directory = await mkdtemp(join(tmpdir(), 'byterival-enrollment-load-'))
const outbox = join(directory, 'outbox.jsonl')
Object.assign(process.env, {
  QA_EMAIL_OUTBOX:outbox, PUBLIC_ORIGIN:'http://localhost:54349', DATABASE_BACKEND:'postgres',
  PG_SCHEMA:'qa_load_' + randomBytes(6).toString('hex'), QA_LOAD_KEY:randomBytes(32).toString('hex'),
})
const metrics = setupLoadMetrics()!
const db = await openDatabase(undefined, metrics)
const outcomes: Record<string, unknown> = {}
async function measured<T>(name: string, jobs: (() => Promise<T>)[]) {
  const start = performance.now()
  const times: number[] = []
  const values = await Promise.all(jobs.map(async job => {
    const begin = performance.now()
    const result = await job()
    times.push(performance.now() - begin)
    return result
  }))
  times.sort((a,b) => a - b)
  outcomes[name] = { attempts:jobs.length, wallMs:Math.round(performance.now()-start),
    p95Ms:Math.round(times[Math.ceil(times.length*.95)-1]) }
  return values
}

try {
  await db.run("INSERT INTO lecturers(id,email,name,password) VALUES ('load-owner','staff@example.invalid','Fictional staff','fixture')")
  await db.run("INSERT INTO courses(id,owner,title,color,artwork) VALUES ('load-course','load-owner','Load Course','#38428f','code')")
  await db.run("INSERT INTO groups(id,course_id,name,color) VALUES ('load-group','load-course','Load Group','#38428f')")
  const organization = await manageOrganization(db,{name:'Fictional organization',description:'',website:null,
    visibility:'public',enrollment:true,suspended:false,archived:false})
  await setLecturerAssignment(db,organization,'load-owner',true)
  await db.run("INSERT INTO course_organizations VALUES ('load-course',?)",organization)
  await setGroupDiscovery(db,'load-owner','load-group','open')
  const password = 'Fictional load verification password'
  const inputs = Array.from({length:50}, (_, index) => ({
    email:'subject-' + index + '@example.invalid', first_name:'Load', last_name:'Student ' + index, password,
  }))
  metrics.reset()
  await measured('registration',inputs.map(input => () => requestStudentRegistration(db,input.email,input)))
  let mail: { email:string;link:string }[] = []
  for (let attempt=0; mail.length<50 && attempt<100; attempt++) {
    const current = await readFile(outbox,'utf8').catch(() => '')
    // Read complete records while the test-only email dispatcher appends.
    mail = current.split('\n').slice(0,-1).map(line => JSON.parse(line))
    if (mail.length<50) await wait(25)
  }
  assert.equal(mail.length,50)
  const verified = await measured('verification',mail.map(({ link }) => async () => {
    const raw = new URLSearchParams(new URL(link).hash.slice(1)).get('token')!
    const results = await Promise.allSettled([verifyStudentLink(db,raw,password), verifyStudentLink(db,raw,password)])
    assert.equal(results.filter(result=>result.status==='fulfilled').length,1)
    return results.find(result=>result.status==='fulfilled')!.value
  }))
  const login = await measured('signIn',inputs.map(({ email }) => () => studentLogin(db,email,password)))
  const accounts = await Promise.all(login.map(async raw => required(await studentSession(db,raw))))
  assert.equal(new Set(accounts.map(account=>account.id)).size,50)
  assert.equal(verified.length,50)
  const requests = await measured('enrollmentRequest',accounts.map(account => async () => {
    const [first, second] = await Promise.all([1,2].map(() => requestEnrollment(db,account.id,'load-group')))
    assert.equal(first,second)
    return first
  }))
  await measured('approval',requests.map(request => async () =>
    Promise.all([1,2].map(() => reviewEnrollment(db,'load-owner',request,{decision:'approve',create:true})))))
  assert.equal((await db.one<{total:number}>("SELECT count(*) AS total FROM memberships WHERE group_id='load-group'"))?.total,50)
  assert.equal((await db.one<{total:number}>("SELECT count(*) AS total FROM student_enrollment_requests WHERE status='approved'"))?.total,50)

  const question: Question = { id:'load-question',text:'Fictional question',type:'single',seconds:15,points:1000,mode:'accuracy',
    shuffle:false,code:'',explanation:'',answers:[{id:'right',text:'Yes',correct:true},{id:'wrong',text:'No',correct:false}] }
  await db.run(`INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated)
    VALUES ('load-quiz','load-owner','load-course','Student practice','',NULL,?,'published',?)`, JSON.stringify([question]),Date.now())
  await setStudentLivePermission(db,'load-owner','load-quiz',true,true)
  let now = Date.now()
  const games = new GameEngine(db,() => now,10)
  const rooms = await Promise.all(accounts.slice(0,3).map(async account => ({
    account:account.id, ...await createStudentLive(db,games,account.id,'load-quiz','guest'),
  })))
  const jobs = accounts.map((account,index) => {
    const room = rooms[index % rooms.length]
    const anonymous = index >= 38
    return async () => ({room, seat: await games.join({pin:room.pin,nickname:anonymous ? 'Guest '+index : undefined},
      undefined, anonymous ? undefined : hash(login[index]), anonymous), account})
  })
  const admitted = await measured('practiceAdmission',jobs)
  await Promise.all(rooms.map(room => games.action(room.id,room.account,'start',undefined,true)))
  now += 20
  await games.advance()
  await measured('practiceAnswer',admitted.map(({room,seat}) => async () => {
    const answer = await games.answer(room.id,seat.raw,question.id,['right'],false,{round:0,revision:1})
    assert.deepEqual(answer?.receipt.selected,['right'])
  }))
  await Promise.all(rooms.map(room => games.action(room.id,room.account,'finish',undefined,true)))
  assert.equal((await db.one<{total:number}>('SELECT count(*) AS total FROM results'))?.total,38)
  assert.equal((await db.one<{total:number}>('SELECT count(*) AS total FROM answers'))?.total,0)
  assert.equal((await db.one<{total:number}>('SELECT count(*) AS total FROM answer_drafts'))?.total,0)
  assert.equal((await db.one<{total:number}>('SELECT count(*) AS total FROM games WHERE ranked=1'))?.total,0)
  assert.equal((await db.one<{total:number}>('SELECT count(*) AS total FROM participants WHERE student_id IS NOT NULL'))?.total,0)
  const {schema:_schema,...resourceUse} = metrics.snapshot()
  console.log(JSON.stringify({accounts:50, duplicateVerificationsRejected:50, duplicateEnrollmentsPrevented:50,
    duplicateApprovalsPrevented:50, practiceRooms:3, guests:12, verifiedPlayers:38, persistedPracticeScores:38, retainedAnswers:0, academicScoresWritten:0,
    outcomes, metrics:resourceUse}))
} finally {
  await db.close()
  await rm(directory,{recursive:true,force:true})
}
