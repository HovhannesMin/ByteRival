import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { io, type Socket } from 'socket.io-client'
import { openDatabase, id, hash, passwordHash } from '../server/db'
import { setGuestPermission } from '../server/guest-practice'
import { setPublicPracticePermission } from '../server/practice'
import { publicPracticeGroup } from '../server/learner-registration'
import type { IntegrityAck, IntegrityObservation, IntegrityReport } from '../shared/integrity'
import type { GuestState } from '../shared/guest'
import type { PracticeState } from '../shared/practice'
import { loadDatabaseIdentity } from '../server/load-metrics'
import type { AnswerReceipt } from '../shared/answer-policy'
import { compareRank, type GameState, type Question, type SessionReport } from '../shared/model'

const target = new URL(process.env.QA_LOAD_TARGET ?? 'http://127.0.0.1:54339')
const key = process.env.QA_LOAD_KEY
assert(target.hostname === '127.0.0.1' && target.protocol === 'http:', 'Editable answer load tests require loopback.')
assert(key && key.length >= 32, 'Missing isolated load key.')
if (process.env.DATABASE_BACKEND === 'postgres')
  assert(new URL(process.env.DATABASE_URL_UNPOOLED!).hostname === '127.0.0.1', 'Use a local PostgreSQL test database.')
const schema = loadDatabaseIdentity()
const integrity = process.env.QA_INTEGRITY_LOAD === '1'
const headers = { Origin: target.origin, 'X-Quiz-Load-Key': key, 'Content-Type': 'application/json' }
async function api<T>(path: string, input?: object, cookie?: string) {
  const response = await fetch(new URL('/api' + path, target), {
    method: input ? 'POST' : 'GET', headers: { ...headers, ...(cookie ? { Cookie: cookie } : {}) },
    body: input ? JSON.stringify(input) : undefined, redirect: 'error', signal: AbortSignal.timeout(15_000),
  })
  assert(response.ok, `HTTP ${response.status} from ${path.split('/').slice(0, 2).join('/')}`)
  return { body: (response.status === 204 ? undefined : await response.json()) as T,
    cookie: response.headers.getSetCookie()[0]?.split(';')[0] }
}
assert.equal((await api<{ schema: string }>('/load-test/metrics')).body.schema, schema, 'Staging database mismatch.')
const db = await openDatabase()

function statistics(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const read = (percentile: number) => Math.round(sorted[Math.ceil(sorted.length * percentile) - 1] ?? 0)
  return { count: sorted.length, p50: read(.5), p95: read(.95), p99: read(.99), max: read(1) }
}
async function waitFor(condition: () => boolean, description: string) {
  const expires = performance.now() + 15_000
  while (!condition()) {
    assert(performance.now() < expires, 'Timed out waiting for ' + description)
    await sleep(10)
  }
}

type Client = { socket: Socket; state?: GameState; unexpected: number; intentional: boolean }
function connect(room: string, cookie: string, role: 'host' | 'student', integrityView = false): Client {
  const client: Client = { socket: io(target.origin, {
    autoConnect: false, reconnection: false, transports: ['websocket'], auth: { room, role, integrityView },
    extraHeaders: { ...headers, Cookie: cookie }, timeout: 10_000,
  }), intentional: false, unexpected: 0 }
  client.socket.on('room:state', (state: GameState) => { client.state = state })
  client.socket.on('disconnect', () => { if (!client.intentional) client.unexpected++ })
  client.socket.connect()
  return client
}

const questions: Question[] = Array.from({ length: 10 }, (_, index) => ({
  id: 'edit-' + index, text: 'Fictional load question ' + index, type: 'multiple', seconds: 5, points: 1000,
  mode: 'speed', code: '', explanation: '', shuffle: true,
  answers: ['a', 'b', 'c', 'd'].map((id) => ({ id, text: id, correct: id !== 'd' })),
}))
const owner = id(), course = id(), group = id(), quiz = id(), assignment = id()
const email = 'editable-' + id() + '@fictional.invalid'
const password = randomBytes(24).toString('hex')
const recordedStudents = new Map<string, string>()
const practiceToken = randomBytes(32).toString('base64url')
let staff = ''
const allClients = new Set<Client>()
const joinWaves: { time: number; count: number }[] = []
async function reserveJoins(count: number) {
  while (joinWaves.reduce((sum, wave) => sum + wave.count, count) > 125) {
    const first = joinWaves.shift()!
    await sleep(Math.max(0, first.time + 61_000 - Date.now()))
  }
  joinWaves.push({ time: Date.now(), count })
}
const close = (client: Client) => { client.intentional = true; client.socket.disconnect(); allClients.delete(client) }

async function prepare() {
  await db.transaction(async () => {
    await db.run('INSERT INTO lecturers(id,email,name,password) VALUES (?,?,?,?)', owner, email, 'Synthetic host', passwordHash(password))
    await db.run('INSERT INTO courses(id,owner,title,color,artwork) VALUES (?,?,?,?,?)', course, owner, 'Synthetic course', '#6843ab', 'code')
    await db.run('INSERT INTO groups(id,course_id,name,color) VALUES (?,?,?,?)', group, course, 'Synthetic group', '#6843ab')
    await db.run("INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated) VALUES (?,?,?,?,?,?,?,'published',?)",
      quiz, owner, course, 'Editable load quiz', '', null, JSON.stringify(questions), Date.now())
    await db.run('INSERT INTO assignments VALUES (?,?,?,?,?)', assignment, group, quiz, 'Editable trial', Date.now())
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    for (let i = 0; i < (integrity ? 60 : 50); i++) {
      const student = id()
      const code = 'LOADTESTAA' + alphabet[Math.floor(i / alphabet.length)] + alphabet[i % alphabet.length]
      await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)', student, owner, 'Synthetic', 'Student ' + i,
        'Synthetic Student ' + i, i % 20, hash(code), 0, Date.now())
      await db.run('INSERT INTO memberships VALUES (?,?,?,0)', group, student, Date.now())
      recordedStudents.set(student, code)
      if (integrity && i === 0) {
        await db.run('INSERT INTO student_accounts(student_id,email,password,created) VALUES (?,?,?,?)', student, 'practice@fictional.invalid', passwordHash(password), Date.now())
        await db.run('INSERT INTO student_sessions VALUES (?,?,?)', hash(practiceToken), student, Date.now()+600_000)
      }
    }
    await setGuestPermission(db, owner, quiz, true)
    if (integrity) await setPublicPracticePermission(db, owner, quiz, true)
  })
  const login = await api('/login', { email, password })
  assert(login.cookie)
  staff = login.cookie
}

async function run(count: number, rounds: number, official = false) {
  const acks: number[] = [], joins: number[] = [], ingressSpread: number[] = []
  const integrityAcks: number[] = [], dashboardTimes: number[] = []
  const participants: Client[] = []
  const { body: room } = await api<{ id: string; pin: string }>('/games',
    { assignment_id: assignment, ranked: official, guests: !official, monitoring: integrity ? 'strict' : 'off', fullscreenMonitoring:integrity, rankingMode: 'speed' }, staff)
  const action = (action: string) => api('/games/' + room.id + '/action', { action }, staff)
  const presenter = connect(room.id, staff, 'host')
  allClients.add(presenter)
  const monitor = integrity ? connect(room.id, staff, 'host', true) : undefined
  if (monitor) allClients.add(monitor)
  let lastChange = 0
  monitor?.socket.on('room:integrity:changed', () => { lastChange = performance.now() })
  try {
    const codes = [...recordedStudents.values()]
    participants.push(...await Promise.all(Array.from({ length: count }, async (_, i) => {
      const start = performance.now()
      // Exercise public admission with a stale but syntactically valid guest cookie.
      const stale = !official && i % 3 === 0 ? 'qa_guest=' + 'q'.repeat(43) + '; qa_student=invalid' : undefined
      const { cookie, body } = await api<{ id: string }>('/join', official
        ? { pin: room.pin, code: codes[i] } : { pin: room.pin, guestMode: true, nickname: 'Guest ' + i }, stale)
      assert(cookie && body.id === room.id)
      joins.push(performance.now() - start)
      const client = connect(room.id, cookie, 'student')
      allClients.add(client)
      return client
    })))
    await waitFor(() => participants.every((p) => p.state?.me) &&
      presenter.state?.players.filter((p) => p.connected).length === count, 'all participants')
    const ids = participants.map((p) => p.state!.me!.id)
    if (monitor) await waitFor(() => monitor.socket.connected, 'authorized integrity monitor')
    const streams = ids.map(() => id())
    const finals = ids.map((_, i) => i % 3 === 0 ? ['a'] : i % 3 === 1 ? ['a','b'] : ['a','b','c'])
    await action('start')
    let rateLimitChecked = false
    for (let round = 0; round < rounds; round++) {
      let savedEvent: IntegrityObservation | undefined
      await waitFor(() => participants.every((p) => p.state?.phase === 'QUESTION_ACTIVE' && p.state.index === round), 'active question')
      const edit = async (client: Client, revision: number, selected: string[], stale = false) => {
        const begin = performance.now()
        const ack = await client.socket.timeout(5000).emitWithAck('room:answer', {
          question: questions[round].id, round, revision, selected,
        }) as { ok: boolean; receipt?: AnswerReceipt; error?: string }
        assert(ack.ok && ack.receipt, 'Draft update failed: ' + ack.error)
        assert.equal(Boolean(ack.receipt.stale), stale)
        if (!stale) assert.equal(ack.receipt.revision, revision)
        if (!stale) assert.deepEqual(ack.receipt.selected, selected)
        acks.push(performance.now() - begin)
      }
      if (integrity) {
        const kinds = ['blur','hidden','visible','copy','fullscreen-enter','fullscreen-exit'] as const
        const makeEvents = (): IntegrityObservation[] => kinds.map((kind, i) => ({
          id:id(), kind, sequence:round*kinds.length+i+1, question:round, ...(kind==='copy' ? {blocked:true} : {}),
        }))
        const events = participants.map(makeEvents)
        const start = performance.now()
        async function record(client: Client, index: number, selected: IntegrityObservation[]) {
          const before = performance.now()
          const reply = await client.socket.timeout(5000).emitWithAck('room:integrity:batch', { stream:streams[index],events:selected }) as IntegrityAck[]
          assert.deepEqual(reply,selected.map(()=> 'recorded'))
          integrityAcks.push(performance.now()-before)
        }
        await Promise.all([
          ...participants.map((client, index)=>record(client,index,events[index])),
          ...participants.map((client)=>edit(client,1,['d'])),
        ])
        savedEvent = events[0][1]
        await record(participants[0],0,[savedEvent])
        await waitFor(()=>lastChange>=start,'private dashboard invalidation')
        const {body:report}=await api<IntegrityReport>('/integrity/'+room.id,undefined,staff)
        assert.equal(report.rows.length,count)
        assert(report.rows.every((row)=>row.exits===round+1 && row.returns===round+1 && row.copies===round+1 &&
          row.fullscreenExits===round+1 && row.blockedAttempts===round+1))
        dashboardTimes.push(performance.now()-start)
      } else await Promise.all(participants.map((client) => edit(client, 1, ['d'])))
      await Promise.all(participants.map((client) => edit(client, 2, ['a','d'])))
      await Promise.all(participants.map((client, i) => edit(client, 3, finals[i])))
      assert(participants.every((p) => p.state?.phase === 'QUESTION_ACTIVE' && !p.state.reveal))
      await edit(participants[0], 2, ['d'], true)
      await edit(participants[0], 3, finals[0])
      const reconnect = participants[0]
      reconnect.intentional = true
      reconnect.socket.disconnect()
      reconnect.state = undefined
      reconnect.socket.connect()
      await waitFor(() => reconnect.state?.me?.draft?.revision === 3, 'saved draft after reconnect')
      reconnect.intentional = false
      if (round > 0) await action('reveal')
      await waitFor(() => presenter.state?.phase === 'ANSWER_REVEAL', 'authoritative reveal')
      assert.equal(presenter.state?.submitted, count)
      const late = await reconnect.socket.timeout(5000).emitWithAck('room:answer', {
        question: questions[round].id, round, revision: 4, selected: ['d'],
      }) as { ok: boolean }
      assert.equal(late.ok, false)
      if (savedEvent && official && count === 5 && round === rounds - 1) {
        // The reconnect starts a fresh socket budget. Replay known IDs so this
        // check adds no events or score changes to the classroom fixture.
        const events = Array.from({ length: 8 }, () => savedEvent)
        const replay = () => reconnect.socket.timeout(5000).emitWithAck('room:integrity:batch', { stream: streams[0], events })
        for (let batch = 0; batch < 6; batch++) assert.deepEqual(await replay(), events.map(() => 'recorded'))
        assert.deepEqual(await replay(), events.map(() => 'retry'))
        rateLimitChecked = true
      }
      if (round < rounds - 1) { await action('next'); await action('next') }
    }
    await Promise.all([action('finish'), action('finish')])
    const { body: report } = await api<SessionReport>('/reports/' + room.id, undefined, staff)
    const answers = await db.all<{ participant_id: string; selected: string; elapsed: number; points: number; correct: number; question_index: number }>(
      'SELECT participant_id,selected,elapsed,points,correct,question_index FROM answers WHERE game_id=?', room.id)
    assert.equal(answers.length, rounds * count)
    assert.equal(new Set(answers.map((a) => a.participant_id + '/' + a.question_index)).size, answers.length)
    assert.equal(report.rankings.length, count)
    const order = [...report.rankings].sort((a, b) =>
      compareRank({ ...a, id: a.student ?? a.id }, { ...b, id: b.student ?? b.id }))
    assert.deepEqual(report.rankings.map((row) => row.id), order.map((row) => row.id))
    for (const [index, participant] of ids.entries()) {
      const records = answers.filter((answer) => answer.participant_id === participant)
      const ranked = report.rankings.find((row) => row.id === participant)!
      for (const record of records) {
        assert.deepEqual(JSON.parse(record.selected), finals[index])
        assert(record.elapsed >= 0 && record.elapsed < 5000)
        assert.equal(record.points, Math.round(1000 * (1 - .5 * record.elapsed / 5000) * (finals[index].length / 3)))
      }
      assert.equal(ranked.score, records.reduce((sum, record) => sum + record.points, 0))
      assert.equal(ranked.correct, records.reduce((sum, record) => sum + record.correct, 0))
      if (!official) assert(ranked.student === null && ranked.guestWorkspace === 1)
    }
    for (let round = 0; round < rounds; round++) {
      const times = answers.filter((a) => a.question_index === round).map((a) => a.elapsed)
      ingressSpread.push(Math.max(...times) - Math.min(...times))
    }
    assert.equal((await db.one<{ count: number }>('SELECT count(*) AS count FROM answer_drafts WHERE game_id=?', room.id))?.count, 0)
    assert.equal(participants.reduce((n, p) => n + p.unexpected, 0), 0)
    assert(statistics(acks).p95 <= 1000 && statistics(acks).p99 <= 2000)
    const monitorRecords = integrity ? await db.one<{ count:number }>('SELECT count(*) AS count FROM fair_play_events WHERE game_id=? AND stream IS NOT NULL',room.id) : undefined
    if(integrity) assert.equal(monitorRecords?.count,count*rounds*6)
    return { count, rounds, official, finalized: answers.length,
      integrityEvents:monitorRecords?.count, rateLimitChecked: integrity ? rateLimitChecked : undefined, integrityAckMs:integrity ? statistics(integrityAcks) : undefined,
      dashboardUpdateMs:integrity ? statistics(dashboardTimes) : undefined, guestParticipants: official ? 0 : count, reconnects: rounds,
      lateUpdatesRejected: rounds, duplicatesChecked: rounds * 2, unexpectedDisconnects: 0, joinMs: statistics(joins),
      ackMs: statistics(acks), serverIngressSpreadMs: statistics(ingressSpread) }
  } finally {
    if (monitor) close(monitor)
    for (const client of [presenter, ...participants]) close(client)
  }
}

async function mixedPractice() {
  const student='qa_student='+practiceToken
  const {body:practice} = await api<{id:string}>('/student/practice',{quiz,group:publicPracticeGroup,kind:'solo',mode:'classic'},student)
  await api('/student/practice/'+practice.id+'/action',{action:'start',index:-1},student)
  const {cookie:guest} = await api('/guest/session',{})
  assert(guest)
  const {body:solo} = await api<GuestState>('/guest/solo',{quiz,mode:'classic'},guest)
  for (let revision=1;revision<=3;revision++) {
    const answer={question:questions[0].id,round:0,revision,selected:revision<3 ? ['d'] : ['a','b']}
    await Promise.all([
      api('/student/practice/'+practice.id+'/answer',answer,student),
      api('/guest/solo/'+solo.id+'/answer',answer,guest),
    ])
  }
  await sleep(5_100)
  const {body:practiced}=await api<PracticeState>('/student/practice/'+practice.id,undefined,student)
  const {body:guested}=await api<GuestState>('/guest/solo/'+solo.id,undefined,guest)
  assert.equal(practiced.phase,'reveal')
  assert.equal(guested.phase,'reveal')
  assert.deepEqual(practiced.selected,['a','b'])
  assert.deepEqual(guested.selected,['a','b'])
  assert(practiced.reveal?.partial && guested.reveal?.partial)
  return {registeredPractice:1,guestSolo:1}
}

try {
  await prepare()
  for (const [label, count, trial] of [
    ['official-5', 5, () => run(5, 10, true)],
    ['guest-50', 50, () => run(50, 10)],
    ['guest-60', 60, () => run(60, 10)],
    ['guest-25x2', 50, () => integrity ? Promise.all([run(25,3,true),run(25,3),mixedPractice()]) : Promise.all([run(25,3),run(25,3)])],
    ['official-50', 50, () => run(50, 10, true)],
    ...(integrity ? [['official-60',60,() => run(60,3,true)] as const] : []),
  ] as const) {
    await reserveJoins(count)
    await api('/load-test/reset', {})
    const result = await trial()
    const { body: metrics } = await api<Record<string, unknown>>('/load-test/metrics')
    const { schema: _schema, ...safe } = metrics
    console.log(JSON.stringify({ trial: label, ...(!Array.isArray(result) ? { result } : { rooms: result }), metrics: safe }))
  }
  const { body: board } = await api<{ id: string; played: number }[]>('/groups/' + group + '/leaderboard', undefined, staff)
  assert.equal(board.length, integrity ? 60 : 50)
  assert(board.every((row) => row.played === 1 && recordedStudents.has(row.id)))
} finally {
  for (const client of allClients) close(client)
  await db.close()
}
