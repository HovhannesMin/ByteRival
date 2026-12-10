import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { io, type Socket } from 'socket.io-client'
import { hash, openDatabase, passwordHash } from '../server/db'
import { setGuestPermission } from '../server/guest-practice'
import { setPublicPracticePermission } from '../server/practice'
import { provisionPublicPractice, publicPracticeGroup } from '../server/learner-registration'
import { manageOrganization, setLecturerAssignment } from '../server/control-data'
import { setGroupDiscovery } from '../server/organizations'
import { loadDatabaseIdentity, requireRemoteStaging } from '../server/load-metrics'
import { scoreAnswer, type GameState, type Question, type SessionReport } from '../shared/model'

const target = new URL(process.env.QA_LOAD_TARGET ?? '')
const key = process.env.QA_LOAD_KEY ?? ''
const pg = new URL(process.env.DATABASE_URL_UNPOOLED ?? '')
assert(process.env.NODE_ENV === 'test' && process.env.DATABASE_BACKEND === 'postgres')
assert.equal(process.env.BIND_HOST, '127.0.0.1')
const remote = process.env.BYTERIVAL_ISOLATED_STAGING === '1'
const paced = remote && process.env.QA_BETA_PACED === '1'
const schema = loadDatabaseIdentity()
if (remote) {
  requireRemoteStaging(pg, schema, target.origin)
  assert.equal(target.href, target.origin + '/')
} else {
  assert.equal(target.protocol, 'http:')
  assert.equal(target.hostname, '127.0.0.1')
  assert.equal(pg.hostname, '127.0.0.1')
}
assert.equal(pg.pathname, '/quizarena_loadtest')
assert(key.length >= 32)
const password = randomUUID() + randomUUID()
const questionCount = 10
const variants = [['a'], ['a', 'b'], ['a', 'b', 'c']]
const questions: Question[] = Array.from({ length: questionCount }, (_, index) => ({
  id: 'beta-' + index, text: 'Synthetic audit question ' + (index + 1), type: 'multiple', seconds: paced ? 145 : 8, points: 1000,
  mode: 'speed', shuffle: true, code: '', explanation: '', answers: ['a', 'b', 'c', 'd'].map(
    (id) => ({ id, text: id, correct: id !== 'd' })),
}))
const mixed = process.env.QA_BETA_MIXED === '1'
const tiers = [[1, 10], [1, 50], [1, 60], [1, 100], [5, 50], [10, 50]] as const
const plan = mixed ? [[1, 50]] as const : tiers
const selectedTier = process.env.QA_BETA_TIER
if (remote) assert(selectedTier === 'B' || selectedTier === 'D', 'Remote staging runs one approved 50 or 100 participant tier at a time.')
if (paced) assert.equal(selectedTier, 'D', 'The paced staging run requires the 100-participant tier.')
const sideCount = 6
type Member = { code: string; ip: string }
type Room = { email: string; id: string; course: string; assignment: string; group: string; students: Member[] }
type Player = { socket: Socket; state?: GameState; unexpected: number; deliberate: boolean }
type Metrics = { schema: string; cpuPercentOneCore: number; peakRssMiB: number; db: object; queue: object }
type Grade = { participant_id: string; selected: string; elapsed: number; points: number; correct: number }
const sockets = new Set<Player>()
const db = await openDatabase(undefined, undefined, false)
let requestFailures = 0
let answerFailures = 0
let joins = 0
let joinFailures = 0
let reconnects = 0
let expectedAnswers = 0
let finalizedResults = 0
let lateRejected = 0
const acks: number[] = [], integrity: number[] = [], joinTimes: number[] = [], skew: number[] = []
const sample = (values: number[]) => {
  const entries = [...values].sort((a, b) => a - b)
  const at = (p: number) => Math.round(entries[Math.ceil(entries.length * p) - 1] ?? 0)
  return { n: entries.length, p50: at(.5), p95: at(.95), p99: at(.99), max: at(1) }
}
async function request<T>(path: string, data?: unknown, cookie?: string, ip = '192.0.2.1') {
  try {
    const res = await fetch(target.origin + '/api' + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { origin: target.origin, 'x-quiz-load-key': key, 'x-quiz-client': ip,
        ...(cookie ? { cookie } : {}), ...(data === undefined ? {} : { 'content-type': 'application/json' }) },
      body: data === undefined ? undefined : JSON.stringify(data), signal: AbortSignal.timeout(12000), redirect: 'error',
    })
    assert(res.ok, 'HTTP ' + res.status + ' ' + path.split('/')[1])
    return { body: (res.status === 204 ? undefined : await res.json()) as T, cookie: res.headers.getSetCookie()[0]?.split(';')[0] }
  } catch (error) { requestFailures++; throw error }
}
async function waitFor(test: () => boolean, step: string) {
  const until = performance.now() + 12000
  while (!test()) {
    assert(performance.now() < until, 'Timed out: ' + step)
    await sleep(10)
  }
}
function connect(game: string, cookie: string, role: string) {
  const socket = io(target.origin, { autoConnect: false, reconnection: false, forceNew: true, transports: ['websocket'],
    auth: { room: game, role }, timeout: 10000, extraHeaders: { origin: target.origin, 'x-quiz-load-key': key, cookie } })
  const player: Player = { socket, unexpected: 0, deliberate: false }
  socket.on('room:state', (state: GameState) => { player.state = state })
  socket.on('disconnect', () => { if (!player.deliberate) player.unexpected++ })
  sockets.add(player)
  socket.connect()
  return player
}
async function fixture(rooms: number, count: number, tier: number) {
  const data: Room[] = []
  const digest = passwordHash(password)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  await db.transaction(async () => {
    for (let i = 0; i < rooms; i++) {
      const owner = randomUUID(), course = randomUUID(), group = randomUUID(), quiz = randomUUID(), assignment = randomUUID()
      const email = owner + '@beta-audit.invalid'
      await db.run('INSERT INTO lecturers(id,email,name,password) VALUES (?,?,?,?)', owner, email, 'Fictional audit lecturer', digest)
      await db.run('INSERT INTO courses(id,owner,title,color,artwork) VALUES (?,?,?,?,?)', course, owner, 'Audit course', '#446688', 'code')
      await db.run('INSERT INTO groups(id,course_id,name,color) VALUES (?,?,?,?)', group, course, 'Audit group', '#446688')
      await db.run("INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated) VALUES (?,?,?,?,?,NULL,?,'published',?)",
        quiz, owner, course, 'Audit quiz', '', JSON.stringify(questions), Date.now())
      await db.run('INSERT INTO assignments VALUES (?,?,?,?,?)', assignment, group, quiz, 'Audit game', Date.now())
      const students = Array.from({ length: count }, (_, j) => {
        const code = 'AUDITBETA' + alphabet[i] + alphabet[Math.floor(j / alphabet.length)] + alphabet[j % alphabet.length]
        return { student: randomUUID(), code, ip: '198.' + (18 + tier) + '.' + (i + 1) + '.' + (j + 1) }
      })
      const enrolled = Date.now()
      await db.run('INSERT INTO students VALUES ' + students.map(() => '(?,?,?,?,?,?,?,?,?)').join(','),
        ...students.flatMap(({ student, code }, j) =>
          [student, owner, 'Fictional', 'Student ' + j, 'Audit Student ' + j, j % 20, hash(code), 0, enrolled]))
      await db.run('INSERT INTO memberships VALUES ' + students.map(() => '(?,?,?,0)').join(','),
        ...students.flatMap(({ student }) => [group, student, enrolled]))
      data.push({ email, id: owner, course, assignment, group, students: students.map(({ code, ip }) => ({ code, ip })) })
    }
  })
  return data
}
async function prepare(room: Room, index: number) {
  const staff = (await request('/login', { email: room.email, password }, undefined, '192.0.2.' + (index + 10))).cookie
  assert(staff)
  const { body: game } = await request<{ id: string; pin: string }>('/games',
    { assignment_id: room.assignment, ranked: true, guests: false, monitoring: 'monitoring', rankingMode: 'speed' }, staff)
  const host = connect(game.id, staff, 'host')
  const connected = await Promise.allSettled(room.students.map(async ({ code, ip }) => {
    const start = performance.now()
    const res = await request<{ id: string }>('/join', { pin: game.pin, code }, undefined, ip)
    assert(res.cookie && res.body.id === game.id)
    joins++
    joinTimes.push(performance.now() - start)
    return connect(game.id, res.cookie, 'student')
  }))
  joinFailures += connected.filter((item) => item.status === 'rejected').length
  const failure = connected.find((item) => item.status === 'rejected')
  if (failure?.status === 'rejected') throw failure.reason
  const players = connected.flatMap((item) => item.status === 'fulfilled' ? [item.value] : [])
  await waitFor(() => host.state?.players.length === players.length && players.every((p) => p.state?.me), 'all classroom sockets')
  return { room, game, staff, host, players, streams: players.map(() => randomUUID()),
    scores: new Map(players.map((p) => [p.state!.me!.id, 0])),
    action: (action: string) => request('/games/' + game.id + '/action', { action }, staff) }
}
async function edit(p: Player, q: Question, round: number, selected: string[], revision: number) {
  const t = performance.now()
  try {
    const ack = await p.socket.timeout(6000).emitWithAck('room:answer', { question: q.id, round, revision, selected })
    assert(ack.ok && ack.receipt?.revision === revision, 'Answer revision rejected')
    assert.deepEqual(ack.receipt.selected, selected)
    acks.push(performance.now() - t)
  } catch (error) { answerFailures++; throw error }
}
async function play(room: Awaited<ReturnType<typeof prepare>>, round: number) {
  const { action, game, players, host, streams, scores } = room
  const q = questions[round]
  await waitFor(() => players.every((p) => p.state?.phase === 'QUESTION_ACTIVE' && p.state.index === round), 'active question')
  if (remote) await sleep(1750)
  assert(players.every((p) => !p.state?.reveal && !p.state?.question?.answers.some((option) => 'correct' in option)))
  await Promise.all(players.map((p) => edit(p, q, round, ['d'], 1)))
  if (paced) await sleep(60_000)
  await Promise.all(players.map(async (p, i) => {
    const start = performance.now()
    const events = ['hidden', 'visible'].map((kind, j) => ({ id: randomUUID(), sequence: round * 2 + j + 1, question: round, kind }))
    assert.deepEqual(await p.socket.timeout(6000).emitWithAck('room:integrity:batch', { stream: streams[i], events }), ['recorded','recorded'])
    integrity.push(performance.now() - start)
  }))
  if (paced) await sleep(60_000)
  await Promise.all(players.map((p, i) => edit(p, q, round, variants[i % variants.length], 2)))
  await edit(players[0], q, round, variants[0], 2)
  if (round === 0 || round === questionCount - 1) {
    const player = players[0]
    player.deliberate = true
    player.socket.disconnect()
    player.state = undefined
    player.socket.connect()
    await waitFor(() => player.state?.me?.draft?.revision === 2, 'saved answer after reconnection')
    player.deliberate = false
    reconnects++
  }
  await action('reveal')
  await waitFor(() => host.state?.phase === 'ANSWER_REVEAL', 'reveal')
  const late = await players[0].socket.timeout(6000).emitWithAck('room:answer',
    { question: q.id, round, revision: 3, selected: ['d'] })
  assert.equal(late.ok, false)
  lateRejected++
  const rows = await db.all<Grade>('SELECT participant_id,selected,elapsed,points,correct FROM answers WHERE game_id=? AND question_index=?', game.id, round)
  assert.equal(rows.length, players.length)
  assert.equal(new Set(rows.map((a) => a.participant_id)).size, rows.length)
  const byPlayer = new Map(rows.map((row) => [row.participant_id, row]))
  for (const [index, player] of players.entries()) {
    const record = byPlayer.get(player.state!.me!.id)!
    assert.deepEqual(JSON.parse(record.selected), variants[index % variants.length])
    const expected = scoreAnswer(q, JSON.parse(record.selected), record.elapsed, true)
    assert.equal(record.points, expected.points)
    assert.equal(Boolean(record.correct), expected.correct)
    scores.set(record.participant_id, scores.get(record.participant_id)! + record.points)
  }
  skew.push(Math.max(...rows.map((r) => r.elapsed)) - Math.min(...rows.map((r) => r.elapsed)))
  expectedAnswers += rows.length
  if (round < questionCount - 1) { await action('next'); await action('next') }
}
async function finish(room: Awaited<ReturnType<typeof prepare>>) {
  const { game, staff, scores, players, action } = room
  await Promise.all([action('finish'), action('finish')])
  const { body: report } = await request<SessionReport>('/reports/' + game.id, undefined, staff)
  assert.equal(report.retainedAnswers, false)
  assert.equal(report.answers.length, 0)
  assert.equal(report.rankings.length, players.length)
  assert.equal(new Set(report.rankings.map((r) => r.id)).size, players.length)
  assert(report.rankings.every((row) => row.score === scores.get(row.id)))
  const expectedOrder = [...report.rankings].sort((a, b) =>
    b.score - a.score || b.correct - a.correct || a.correctTime - b.correctTime || (a.student ?? a.id).localeCompare(b.student ?? b.id))
  assert.deepEqual(report.rankings.map((r) => r.id), expectedOrder.map((r) => r.id))
  const { body: board } = await request<{ id: string; score: number; played: number }[]>('/groups/' + room.room.group + '/leaderboard', undefined, staff)
  const byStudent = new Map(report.rankings.map((r) => [r.student, r.score]))
  assert.equal(board.length, players.length)
  assert(board.every((row) => row.score === byStudent.get(row.id) && row.played === 1))
  assert.equal((await db.one<{ n: number }>('SELECT count(*) AS n FROM answers WHERE game_id=?', game.id))?.n, 0)
  assert.equal((await db.one<{ n: number }>('SELECT count(*) AS n FROM answer_drafts WHERE game_id=?', game.id))?.n, 0)
  assert.equal((await db.one<{ n: number }>('SELECT count(*) AS n FROM fair_play_events WHERE game_id=? AND stream IS NOT NULL', game.id))?.n,
    players.length * questionCount * 2)
  finalizedResults += players.length
}
async function prepareMixed(room: Room) {
  const quiz = randomUUID()
  const supported = { ...questions[0], id: 'side-question', seconds: 4 }
  const enrolled: string[] = []
  await db.transaction(async () => {
    await provisionPublicPractice(db)
    await db.run(`INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated)
      VALUES (?,?,?,?,?,NULL,?,'published',?)`, quiz, room.id, room.course, 'Mixed traffic sample', '', JSON.stringify([supported]), Date.now())
    await setGuestPermission(db, room.id, quiz, true)
    await setPublicPracticePermission(db, room.id, quiz, true)
    const organization = await manageOrganization(db, {
      name: 'Fictional beta organization', description: '', website: null, visibility: 'public', enrollment: true,
      suspended: false, archived: false,
    })
    await setLecturerAssignment(db, organization, room.id, true)
    await db.run('INSERT INTO course_organizations VALUES (?,?)', room.course, organization)
    await setGroupDiscovery(db, room.id, room.group, 'open')
    const owner = (await db.one<{ owner: string }>('SELECT owner FROM courses WHERE id=(SELECT course_id FROM groups WHERE id=?)', publicPracticeGroup))!.owner
    for (let i = 0; i < sideCount; i++) {
      const student = randomUUID()
      const email = student + '@beta-audit.invalid'
      await db.run('INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)',
        student, owner, 'Synthetic', 'Learner', 'Synthetic Learner '+i, i, hash(randomUUID()), 0, Date.now())
      await db.run('INSERT INTO student_accounts(student_id,email,password,created,verified_at) VALUES (?,?,?,?,?)',
        student, email, passwordHash(password), Date.now(), Date.now())
      enrolled.push(email)
    }
  })
  return { room, quiz, supported, enrolled }
}
async function runMixed(fixture: Awaited<ReturnType<typeof prepareMixed>>, host: Player) {
  await waitFor(() => host.state?.phase === 'QUESTION_ACTIVE', 'active classroom alongside mixed traffic')
  const { room, quiz, supported, enrolled } = fixture
  const jobs = enrolled.map(async (email, index) => {
    const ip = '203.0.113.' + (index + 1)
    const { cookie } = await request('/student/login', { email, password }, undefined, ip)
    assert(cookie)
    const { body: enrollment } = await request<{ id: string }>('/student/enrollment/requests', { group: room.group }, cookie, ip)
    assert(enrollment.id)
    const { body: practice } = await request<{ id: string }>('/student/practice',
      { kind: 'solo', mode: 'classic', quiz, group: publicPracticeGroup }, cookie, ip)
    const base = '/student/practice/' + practice.id
    await request(base + '/action', { action: 'start', index: -1 }, cookie, ip)
    for (const [i, selected] of [['d'], ['a','b']].entries()) await request(base + '/answer',
      { question: supported.id, round: 0, revision: i + 1, selected }, cookie, ip)
    await sleep(4200)
    await request(base + '/action', { action: 'next', index: 0 }, cookie, ip)
    const { body } = await request<{ phase: string; me: { score: number } }>(base, undefined, cookie, ip)
    assert.equal(body.phase, 'completed')
    assert(body.me.score > 0)
  })
  const guests = Array.from({ length: sideCount }, async (_, index) => {
    const ip = '203.0.113.' + (index + 20)
    const { cookie } = await request('/guest/session', {}, undefined, ip)
    assert(cookie)
    const { body: practice } = await request<{ id: string }>('/guest/solo', { mode: 'classic', quiz }, cookie, ip)
    const base = '/guest/solo/' + practice.id
    for (const [i, selected] of [['d'], ['a','b']].entries()) await request(base + '/answer',
      { question: supported.id, round: 0, revision: i + 1, selected }, cookie, ip)
    await sleep(4200)
    const { body } = await request<{ phase: string }>(base + '/next', { index: 0 }, cookie, ip)
    assert.equal(body.phase, 'completed')
  })
  await Promise.all([...jobs,...guests])
  assert.equal((await db.one<{ n: number }>("SELECT count(*) AS n FROM student_enrollment_requests WHERE group_id=? AND status='pending'",room.group))?.n,sideCount)
  assert.equal((await db.one<{ n: number }>('SELECT count(*) AS n FROM practice_results'))?.n,sideCount)
  assert.equal((await db.one<{ n: number }>('SELECT count(*) AS n FROM practice_answers'))?.n,0)
  return { registeredLogins:sideCount, pendingEnrollments:sideCount, registeredSoloCompletions:sideCount, guestSoloCompletions:sideCount }
}
function close() {
  const disconnects = [...sockets].reduce((n, player) => n + player.unexpected, 0)
  for (const player of sockets) { player.deliberate = true; player.socket.disconnect() }
  sockets.clear()
  return disconnects
}
function reset() {
  for (const list of [acks, integrity, joinTimes, skew]) list.length = 0
  requestFailures = answerFailures = joins = joinFailures = reconnects = expectedAnswers = finalizedResults = lateRejected = 0
}
try {
  assert.equal((await request<Metrics>('/load-test/metrics')).body.schema, schema)
  for (const [index, [rooms, players]] of plan.entries()) {
    if (selectedTier && selectedTier !== 'ABCDEF'[index]) continue
    reset()
    const fixtureRooms = await fixture(rooms, players, index)
    const side = mixed ? await prepareMixed(fixtureRooms[0]) : undefined
    await request('/load-test/reset', {})
    let failure: unknown
    let staged = 'admission'
    let concurrent
    try {
      const active = await Promise.all(fixtureRooms.map(prepare))
      staged = 'active'
      await Promise.all(active.map((room) => room.action('start')))
      const rounds = async () => {
        for (let round = 0; round < questionCount; round++) await Promise.all(active.map((room) => play(room, round)))
      }
      if (side) [,concurrent] = await Promise.all([rounds(),runMixed(side,active[0].host)])
      else await rounds()
      staged = 'finalization'
      await Promise.all(active.map(finish))
    } catch (error) { failure = error }
    const unexpectedDisconnects = close()
    const { body: { schema: _schema, ...metrics } } = await request<Metrics>('/load-test/metrics')
    const { n: loadConnections } = (await db.one<{ n: number }>(
      "SELECT count(*) AS n FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend'"))!
    const ack = sample(acks)
    const passed = !failure && unexpectedDisconnects === 0 && !requestFailures && !answerFailures && ack.p95 < 500
    console.log(JSON.stringify({ scenario: mixed ? 'H' : 'ABCDEF'[index], rooms, players, total: rooms * players + (side ? sideCount * 2 : 0), passed, paced: paced || undefined, concurrent,
      reason: failure instanceof Error ? staged + ': ' + failure.message.split('\n')[0] : !passed ? 'target exceeded' : undefined,
      joins, joinFailures, unexpectedDisconnects, reconnects, requestFailures, answerFailures, expectedAnswers, finalizedResults,
      lateRejected, loadConnections, ackMs: ack, integrityAckMs: sample(integrity), joinMs: sample(joinTimes),
      ingressSpreadMs: sample(skew), duplicateFinalResults: failure ? undefined : 0, metrics }))
    if (!passed) { process.exitCode = 1; break }
  }
} finally { close(); await db.close() }
