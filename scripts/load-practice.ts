import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { io, type Socket } from 'socket.io-client'
import { openDatabase, hash, token, type DB } from '../server/db'
import { loadDatabaseIdentity } from '../server/load-metrics'
import { setPracticePermission } from '../server/practice'
import type { Question } from '../shared/model'
import type { PracticeState } from '../shared/practice'

const target = new URL(process.env.QA_LOAD_TARGET ?? '')
assert.equal(target.hostname, '127.0.0.1', 'Practice load tests only run on loopback.')
assert.equal(target.protocol, 'http:')
assert.equal(process.env.BIND_HOST, '127.0.0.1')
if (process.env.DATABASE_BACKEND === 'postgres')
  assert.equal(new URL(process.env.DATABASE_URL_UNPOOLED ?? '').hostname, '127.0.0.1')
const expected = loadDatabaseIdentity()
const key = process.env.QA_LOAD_KEY ?? ''
assert(key.length >= 32)
const count = Number(process.env.QA_PRACTICE_ROOMS ?? '10')
const mixed = process.env.QA_PRACTICE_MIXED === '1'
assert(Number.isInteger(count) && count > 0 && count <= 10)
const headers = { Origin: target.origin, 'X-Quiz-Load-Key': key }
const questions: Question[] = Array.from({ length: 10 }, (_, i) => ({
  id: 'q-' + i, text: 'Fictional practice question ' + (i + 1), seconds: 20,
  explanation: 'One is correct.', code: '', type: 'single', points: 1000, mode: 'accuracy', shuffle: true,
  answers: [{ id: 'one', text: 'One', correct: true }, { id: 'two', text: 'Two', correct: false }],
}))
async function call<T>(path: string, data?: unknown, cookie = '') {
  const res = await fetch(new URL('/api' + path, target), {
    method: data === undefined ? 'GET' : 'POST',
    headers: { ...headers, Cookie: cookie, ...(data !== undefined && { 'Content-Type': 'application/json' }) },
    body: data === undefined ? undefined : JSON.stringify(data), signal: AbortSignal.timeout(15_000), redirect: 'error',
  })
  assert(res.ok, path + ' returned ' + res.status)
  return (res.status === 204 ? undefined : await res.json()) as T
}
assert.equal((await call<{ schema: string }>('/load-test/metrics')).schema, expected, 'The load server and fixture database differ.')

type Player = { cookie: string; socket?: Socket }
type Fixture = { group: string; quiz: string; players: Player[]; room?: string }
const latencies: number[] = []
const duplicateRejections: string[] = []
let failures = 0
let reconnects = 0
let disconnects = 0
let closing = false
const active: Socket[] = []
const prefix = 'practice-load-' + randomBytes(6).toString('hex')
async function fixtures(db: DB) {
  const rooms: Fixture[] = []
  await db.transaction(async () => {
    const owner = prefix
    await db.run('INSERT INTO lecturers(id,email,name,password) VALUES (?,?,?,?)',
      owner, owner + '@example.invalid', 'Fictional load instructor', 'unusable load test placeholder')
    await db.run('INSERT INTO courses(id,owner,title,color,artwork) VALUES (?,?,?,?,?)', prefix, owner, 'Practice Load', '#725acc', 'code')
    for (let i = 0; i < count; i++) {
      const group = prefix + '-group-' + i
      const quiz = prefix + '-quiz-' + i
      await db.run('INSERT INTO groups(id,course_id,name,color) VALUES (?,?,?,?)', group, prefix, 'Fictional room ' + i, '#725acc')
      await db.run("INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated) VALUES (?,?,?,?,?,NULL,?,'published',?)", quiz, owner, prefix, 'Load practice', '', JSON.stringify(questions), Date.now())
      await setPracticePermission(db, owner, quiz, group, true, true)
      const players: Player[] = []
      for (let j = 0; j < 5; j++) {
        const id = randomUUID()
        const raw = token()
        await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)', id, owner, 'Load', String(j), 'Player ' + j, j, hash(id), 0, Date.now())
        await db.run('INSERT INTO memberships VALUES (?,?,?,0)', group, id, Date.now())
        await db.run('INSERT INTO student_accounts(student_id,email,password,created) VALUES (?,?,?,?)',
          id, id + '@example.invalid', 'unusable load test placeholder', Date.now())
        await db.run('INSERT INTO student_sessions VALUES (?,?,?)', hash(raw), id, Date.now() + 60 * 60_000)
        players.push({ cookie: 'qa_student=' + raw })
      }
      rooms.push({ group, quiz, players })
    }
  })
  return rooms
}
async function connect(player: Player, room: string) {
  const socket = io(target.origin + '/practice', {
    auth: { room }, extraHeaders: { ...headers, Cookie: player.cookie },
    transports: ['websocket'], forceNew: true, reconnection: false, timeout: 5_000,
  })
  active.push(socket)
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve)
    socket.once('connect_error', reject)
  })
  socket.on('disconnect', (reason) => {
    if (!closing && reason !== 'io client disconnect') disconnects++
  })
  player.socket = socket
}
async function prepare(fixture: Fixture) {
  const [host, ...others] = fixture.players
  const create = await call<{ id: string }>('/student/practice', {
    quiz: fixture.quiz, group: fixture.group, kind: 'private', mode: 'neural',
  }, host.cookie)
  fixture.room = create.id
  const path = '/student/practice/' + create.id
  const lobby = await call<PracticeState>(path, undefined, host.cookie)
  await Promise.all(others.map((p) => call('/student/practice/join', { pin: lobby.pin }, p.cookie)))
  await Promise.all(fixture.players.map((player) => connect(player, create.id)))
}
async function play(fixture: Fixture) {
  const [host] = fixture.players
  const room = fixture.room!
  const path = '/student/practice/' + room
  await call(path + '/action', { action: 'start', index: -1 }, host.cookie)
  for (let round = 0; round < questions.length; round++) {
    if (round === 4) {
      const peer = fixture.players[4]
      peer.socket?.disconnect()
      await connect(peer, room)
      assert.equal((await call<PracticeState>(path, undefined, peer.cookie)).index, round)
      reconnects++
    }
    await Promise.all(fixture.players.map(async (player, playerIndex) => {
      const selected = [playerIndex === 0 || round !== 0 ? 'one' : 'two']
      const start = performance.now()
      const packet = { question: questions[round].id, selected }
      const ack = await player.socket!.timeout(10_000).emitWithAck('answer', packet) as { ok: boolean }
      latencies.push(performance.now() - start)
      if (!ack.ok) failures++
    }))
    if (round === 0) {
      const replay = await host.socket!.timeout(10_000).emitWithAck('answer', { question: questions[round].id, selected: ['two'] }) as { ok: boolean }
      if (!replay.ok) duplicateRejections.push(room)
    }
    const reveal = await call<PracticeState>(path, undefined, host.cookie)
    assert.equal(reveal.phase, 'reveal')
    await call(path + '/action', { action: 'next', index: round }, host.cookie)
  }
  const result = await call<PracticeState>(path, undefined, host.cookie)
  assert.equal(result.phase, 'completed')
  assert.deepEqual(result.standings?.map((row) => row.rank), [1,2,2,2,2])
  assert.deepEqual(result.standings?.map((row) => row.score), [10000,9000,9000,9000,9000])
}
const db = await openDatabase()
try {
  const rooms = await fixtures(db)
  await Promise.all(rooms.map(prepare))
  if (mixed) {
    const until = Date.now() + 60_000
    while (!await db.one("SELECT id FROM games WHERE phase='QUESTION_ACTIVE' LIMIT 1")) {
      assert(Date.now() < until, 'No official classroom became active during this run.')
      await sleep(75)
    }
  } else await call('/load-test/reset', {})
  await Promise.all(rooms.map(play))
  const stored = await db.one<{ answers: number; results: number; official: number }>(`SELECT
    (SELECT count(*) FROM practice_answers a JOIN practice_rooms p ON p.id=a.room_id JOIN groups g ON g.id=p.group_id WHERE g.course_id=?) AS answers,
    (SELECT count(*) FROM practice_results a JOIN practice_rooms p ON p.id=a.room_id JOIN groups g ON g.id=p.group_id WHERE g.course_id=?) AS results,
    (SELECT count(*) FROM games x JOIN assignments a ON a.id=x.assignment_id JOIN groups g ON g.id=a.group_id WHERE g.course_id=?) AS official`, prefix, prefix, prefix)
  assert.deepEqual({ ...stored }, { answers: count * 50, results: count * 5, official: 0 })
  assert.equal(duplicateRejections.length, count)
  assert.equal(failures + disconnects, 0)
  latencies.sort((a, b) => a - b)
  const percentile = (p: number) => Math.round(latencies[Math.ceil(latencies.length * p) - 1] * 10) / 10
  console.log(JSON.stringify({ practiceRooms: rooms.length, players: count * 5, mixed, ...stored, failures, disconnects, reconnects,
    duplicateRejections: duplicateRejections.length, p50Ms: percentile(.5), p95Ms: percentile(.95), p99Ms: percentile(.99),
    resources: await call('/load-test/metrics') }))
} finally {
  closing = true
  for (const socket of active) socket.disconnect()
  await db.close()
}
