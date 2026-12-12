import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { io, type Socket } from 'socket.io-client'
import sharp from 'sharp'
import { learnerOwner, provisionPublicPractice } from '../server/learner-registration'
import { loadDatabaseIdentity } from '../server/load-metrics'
import { storeMedia } from '../server/media-import'
import type { GuestState } from '../shared/guest'
import type { PracticeState } from '../shared/practice'
import { openDatabase, id, hash, passwordHash, type DB } from '../server/db'
import { animatedFixture } from './media-fixture'
import { compareRank, scoreAnswer, type GameState, type HostAction, type Leader, type Question, type SessionReport } from '../shared/model'

const key = process.env.QA_LOAD_KEY
const schema = loadDatabaseIdentity()
const target = new URL(process.env.QA_LOAD_TARGET ?? 'http://127.0.0.1:54331')
const origin = process.env.PUBLIC_ORIGIN ?? target.origin
const tiers = (process.env.QA_LOAD_TIERS ?? '10,25,50,75,100').split(',').map(Number)
const seconds = Number(process.env.QA_LOAD_SECONDS ?? 15)
const timeLimit = Math.max(30_000, (seconds + 20) * 1000)
assert(key && key.length >= 32, 'Set QA_LOAD_KEY to the staging key')
if (process.env.QA_LOAD_LOCAL_SQLITE === '1')
  assert(target.hostname === '127.0.0.1' && target.protocol === 'http:', 'SQLite trials must target loopback')
assert(target.protocol === 'https:' || (target.protocol === 'http:' && target.hostname === '127.0.0.1'))
assert(tiers.length && tiers.length <= 5 && tiers.every((n) => [10, 25, 50, 60, 75, 100].includes(n)))
assert(Number.isInteger(seconds) && seconds >= 5 && seconds <= 30)

const headers = { Origin: origin, 'X-Quiz-Load-Key': key }
const interactive = process.env.QA_LOAD_V13 === '1'
const verified = process.env.QA_LOAD_VERIFIED === '1'
const multimedia = process.env.QA_LOAD_MULTIMEDIA === '1'
const guestMix = process.env.QA_LOAD_GUEST_MIX === '1'
if (guestMix) assert(process.env.QA_LOAD_LOCAL_SQLITE === '1' && verified, 'Mixed guest testing requires isolated SQLite and verified students')
if (multimedia) assert(process.env.QA_LOAD_LOCAL_SQLITE === '1', 'Multimedia load testing requires isolated local SQLite')
const baseQuestions: Question[] = Array.from({ length: 10 }, (_, i) => ({
  id: 'q-' + i, text: 'Load test question ' + (i + 1), type: 'single',
  seconds, points: 1000, mode: i % 2 ? 'accuracy' : 'speed', shuffle: true,
  explanation: '', code: '',
  answers: ['yes', 'no'].map((answer) => ({ id: answer, text: answer, correct: answer === 'yes' })),
}))

function summary(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const percentile = (p: number) => Math.round(sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] ?? 0)
  return { count: values.length, p50Ms: percentile(.5), p95Ms: percentile(.95), p99Ms: percentile(.99), maxMs: percentile(1) }
}
async function waitFor(predicate: () => unknown, description: string) {
  const end = performance.now() + timeLimit
  while (!predicate()) {
    if (performance.now() >= end) throw new Error('Timed out: ' + description)
    await sleep(20)
  }
}
type Client = { socket: Socket; cookie: string; state?: GameState }
const joinWaves: { at: number; count: number }[] = []
async function reserveJoinBudget(count: number) {
  // Each trial should exercise the real per-IP limiter. Wait only when the
  // next wave would overlap the previous trial's one-minute window.
  const windowMs = 61_000
  while (joinWaves.reduce((total, wave) => total + wave.count, count) > 125) {
    const oldest = joinWaves.shift()!
    await sleep(Math.max(0, oldest.at + windowMs - Date.now()))
  }
  joinWaves.push({ at: Date.now(), count })
}
function connect(room: string, cookie: string, role: 'host' | 'student') {
  const client: Client = {
    cookie,
    socket: io(target.origin, {
      autoConnect: false, reconnection: true, reconnectionAttempts: 2,
      transports: ['websocket'], auth: { room, role },
      extraHeaders: { ...headers, Cookie: cookie }, timeout: timeLimit,
    }),
  }
  client.socket.on('room:state', (state: GameState) => { client.state = state })
  client.socket.connect()
  return client
}
async function fixture(db: DB, count: number) {
  const owner = id(), course = id(), group = id(), quiz = id(), assignment = id()
  const email = `load-${randomUUID()}@example.invalid`
  const password = randomBytes(24).toString('hex')
  const questions = structuredClone(baseQuestions)
  const roster = await db.transaction(async () => {
    await db.run('INSERT INTO lecturers (id,email,name,password) VALUES (?,?,?,?)', owner, email, 'Synthetic host', passwordHash(password))
    if (multimedia) {
      const pixelData = randomBytes(480 * 320 * 3)
      const png = await sharp(pixelData, { raw: { width: 480, height: 320, channels: 3 } }).png().toBuffer()
      const still = (await storeMedia(db, owner, png)).url
      const gif = (await storeMedia(db, owner, animatedFixture)).url
      Object.assign(questions[1], { image: still, imageAlt: 'Synthetic color pattern' })
      Object.assign(questions[2], { image: gif, imageAlt: 'Two alternating frames' })
      Object.assign(questions[3].answers[0], { text: '', image: gif, imageAlt: 'Alternating frames' })
      Object.assign(questions[3].answers[1], { image: still, imageAlt: 'Color pattern' })
      Object.assign(questions[4], { type: 'code', code: 'int main(void) { return 0; }', language: 'C' })
      questions[5].type = 'poll'
      for (const option of questions[5].answers) option.correct = false
      if (interactive) {
        Object.assign(questions[6], { type: 'puzzle', answers: [], language: 'C', interaction: {
          kind: 'puzzle', items: [{ id: 'first', text: 'int x = 3;' }, { id: 'second', text: 'x++;' }, { id: 'third', text: 'return x;' }],
          sequences: [['first', 'second', 'third']],
        } })
        Object.assign(questions[7], { type: 'typed', answers: [], interaction: {
          kind: 'typed', accepted: ['1101', '0b1101'], caseSensitive: true, collapseSpaces: false,
        } })
        Object.assign(questions[8], { type: 'match', answers: [], interaction: { kind: 'match',
          left: [{ id: 'l1', text: 'int' }, { id: 'l2', text: 'char' }], right: [{ id: 'r1', text: 'integer' }, { id: 'r2', text: 'character' }],
          pairs: [['l1', 'r1'], ['l2', 'r2']],
        } })
      }
    }
    await db.run('INSERT INTO courses (id,owner,title,color,artwork) VALUES (?,?,?,?,?)', course, owner, 'Load course', '#6d48ec', 'code')
    await db.run('INSERT INTO groups (id,course_id,name,color) VALUES (?,?,?,?)', group, course, 'Load group', '#6d48ec')
    await db.run('INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated) VALUES (?,?,?,?,?,?,?,\'published\',?)',
      quiz, owner, course, 'Load quiz', '', null, JSON.stringify(questions), Date.now())
    await db.run('INSERT INTO assignments VALUES (?,?,?,?,?)', assignment, group, quiz, 'Load assignment', Date.now())
    const now = Date.now()
    const roster = Array.from({ length: count }, (_, i) => ({
      studentId: id(), code: Array.from(randomBytes(12), (byte) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[byte & 31]).join(''),
      name: 'Load Student ' + String(i + 1).padStart(3, '0'),
      account: id(), raw: randomBytes(32).toString('base64url'),
    }))
    await db.run('INSERT INTO students VALUES ' + roster.map(() => '(?,?,?,?,?,?,?,0,?)').join(','),
      ...roster.flatMap(({ studentId, code, name }, i) => [studentId, owner, name, 'Synthetic', name, i % 20, hash(code), now]))
    await db.run('INSERT INTO memberships VALUES ' + roster.map(() => '(?,?,?,0)').join(','),
      ...roster.flatMap(({ studentId }) => [group, studentId, now]))
    if (verified) {
      await provisionPublicPractice(db)
      await db.run('INSERT INTO students VALUES ' + roster.map(() => '(?,?,?,?,?,?,?,0,?)').join(','),
        ...roster.flatMap(({ account, name }, i) => [account, learnerOwner, name, 'Synthetic', name, i % 20, hash(account), now]))
      await db.run('INSERT INTO student_accounts(student_id,email,password,created) VALUES ' + roster.map(() => '(?,?,?,?)').join(','),
        ...roster.flatMap(({ account }) => [account, account + '@example.invalid', 'load-only account', now]))
      await db.run('INSERT INTO student_account_links VALUES ' + roster.map(() => '(?,?,?,?)').join(','),
        ...roster.flatMap(({ account, studentId }) => [studentId, account, owner, now]))
      await db.run('INSERT INTO student_sessions VALUES ' + roster.map(() => '(?,?,?)').join(','),
        ...roster.flatMap(({ raw, account }) => [hash(raw), account, now + 60 * 60_000]))
    }
    return roster
  })
  return { email, password, group, quiz, assignment, roster, questions }
}

async function run(db: DB, count: number) {
  const f = await fixture(db, count)
  const questions = f.questions
  type AnswerSnapshot={participant_id:string;question_index:number;selected:string;points:number;correct:number;elapsed:number}
  const roundAnswers:AnswerSnapshot[]=[]
  const competitiveCount = questions.filter((q) => q.type !== 'poll').length
  const clients: Client[] = []
  const joins: number[] = [], acks: number[] = [], requests: number[] = [], reconnects: number[] = []
  const ingressSpread: number[] = [], dispatchSpread: number[] = []
  const answerRounds: number[] = []
  const mediaTimes: number[] = []
  let mediaBytes = 0, signalAcks = 0, signalMs = 0
  const failures: Record<string, number> = {}
  let socketsDropped = 0, plannedDisconnects = 0, duplicateRejections = 0
  let audit = false
  let completed = false
  const guestJoins: number[] = [], guestAnswerAcks: number[] = [], soloAcks: number[] = []
  const guestSockets: Client[] = []
  let guestCompleted = 0
  let guestAnswers = 0
  let privateCompleted = 0
  let mixedTrial: Awaited<ReturnType<typeof prepareMixed>> | undefined
  let room: string | undefined
  let hostCookie: string | undefined
  let failure: string | undefined
  const failed = (key: string) => { failures[key] = (failures[key] ?? 0) + 1 }
  async function api<T>(path: string, input?: object, cookie?: string, method = input === undefined ? 'GET' : 'POST') {
    const start = performance.now()
    let res: Response
    try {
      res = await fetch(new URL('/api' + path, target), {
        method,
        headers: { ...headers, ...(cookie ? { Cookie: cookie } : {}), 'Content-Type': 'application/json' },
        body: input === undefined ? undefined : JSON.stringify(input), signal: AbortSignal.timeout(timeLimit),
        redirect: 'error',
      })
    } catch (error) { failed('transport'); throw error }
    requests.push(performance.now() - start)
    if (!res.ok) {
      failed('http_' + res.status)
      throw new Error(`HTTP ${res.status} from ${path.startsWith('/games') ? '/games' : path}`)
    }
    return { data: (res.status === 204 ? undefined : await res.json()) as T, cookie: res.headers.get('set-cookie')?.split(';')[0] }
  }
  async function prepareMixed(staff: string) {
    await api('/guest-permissions/' + f.quiz, { enabled: true }, staff, 'PUT')
    await api('/practice-permissions/' + f.quiz + '/' + f.group, { solo: false, multiplayer: true }, staff, 'PUT')
    const session = async () => {
      const { cookie } = await api('/guest/session', {})
      assert(cookie && cookie.startsWith('qa_guest='))
      return cookie
    }
    const solo = await Promise.all(Array.from({ length: 16 }, async () => {
      const cookie = await session()
      const { data } = await api<GuestState>('/guest/solo', { quiz: f.quiz, mode: 'classic' }, cookie)
      return { cookie, state: data }
    }))
    const { data: live } = await api<{ id: string; pin: string }>('/games', {
      assignment_id: f.assignment, ranked: false, guests: true, monitoring: 'off',
    }, staff)
    const roomAction = (action: HostAction) => api('/games/' + live.id + '/action', { action }, staff)
    const multiplayerCookies = await Promise.all(Array.from({ length: 4 }, async (_, player) => {
      const cookie = await session()
      const start = performance.now()
      const { data } = await api<{ id: string }>('/guest/join', { pin: live.pin, nickname: 'Load Guest ' + player }, cookie)
      assert.equal(data.id, live.id)
      const client = connect(live.id, cookie, 'student')
      guestSockets.push(client)
      client.socket.on('disconnect', (reason) => { if (reason !== 'io client disconnect') socketsDropped++ })
      await waitFor(() => client.socket.connected && client.state?.me, 'guest receives live lobby')
      guestJoins.push(performance.now() - start)
      return cookie
    }))
    const registered = f.roster.slice(0, 2).map(({ raw }) => 'qa_student=' + raw)
    const { data: practice } = await api<{ id: string }>('/student/practice', { quiz: f.quiz, group: f.group, mode: 'classic', kind: 'private' }, registered[0])
    const privatePath = '/student/practice/' + practice.id
    const { data: lobby } = await api<PracticeState>(privatePath, undefined, registered[0])
    assert(lobby.pin)
    await api('/student/practice/join', { pin: lobby.pin }, registered[1])
    const advance = (action: 'start' | 'next', index: number) => api(privatePath + '/action', { action, index }, registered[0])
    await Promise.all([advance('start', -1), roomAction('start')])
    return {
      async round(index: number, question: Question, selected: string[]) {
        await waitFor(() => guestSockets.every((c) => c.state?.phase === 'QUESTION_ACTIVE' && c.state?.index === index), 'guest live question')
        await Promise.all([
          Promise.all(guestSockets.map(async (c) => {
            const sent = performance.now()
            const ack = await c.socket.timeout(timeLimit).emitWithAck('room:answer', { question: question.id, selected })
            assert.equal(ack.ok, true)
            guestAnswerAcks.push(performance.now() - sent)
            guestAnswers++
          })),
          Promise.all(solo.map(async (p) => {
            assert.equal(p.state.question?.id, question.id)
            assert.equal(p.state.reveal, undefined)
            const path = '/guest/solo/' + p.state.id
            const sent = performance.now()
            const { data: answered } = await api<GuestState>(path + '/answer', { question: question.id, selected }, p.cookie)
            soloAcks.push(performance.now() - sent)
            assert.equal(answered.reveal?.yourCorrect, question.type === 'poll' ? undefined : true)
            p.state = (await api<GuestState>(path + '/next', { index }, p.cookie)).data
          })),
          Promise.all(registered.map((cookie) => api(privatePath + '/answer', { question: question.id, selected }, cookie)))
            .then(() => advance('next', index)),
        ])
        await waitFor(() => guestSockets.every((c) => c.state?.phase === 'ANSWER_REVEAL'), 'all guest live answers revealed')
        await roomAction('next')
        if (question.type !== 'poll') await roomAction('next')
      },
      async verify() {
        assert(solo.every(({ state }) => state.phase === 'completed' && state.metrics.correct === competitiveCount && state.metrics.incorrect === 0))
        guestCompleted = solo.length
        const practiceState = (await api<PracticeState>(privatePath, undefined, registered[0])).data
        assert.equal(practiceState.phase, 'completed')
        assert(practiceState.standings?.every((p) => p.correct === competitiveCount))
        privateCompleted = practiceState.standings?.length ?? 0
        assert.equal(privateCompleted, 2)
        const report = (await api<SessionReport>('/reports/' + live.id, undefined, staff)).data
        assert.equal(report.rankings.length, 4)
        assert(report.rankings.every((row) => row.correct === competitiveCount))
        assert.equal(guestAnswers, 4 * questions.length)
        const recorded = await db.one<{ count: number }>('SELECT count(*) AS count FROM participants WHERE game_id=? AND guest_workspace=1 AND student_id IS NULL AND linked_student_id IS NULL', live.id)
        assert.equal(recorded?.count, 4)
        await Promise.all([...solo.map((p) => p.cookie), ...multiplayerCookies].map((cookie) => api('/guest/session', undefined, cookie, 'DELETE')))
        const ended = await Promise.all(solo.map(async ({ cookie }) => !(await api<{ active: boolean }>('/guest/session', undefined, cookie)).data.active))
        assert(ended.every(Boolean))
      },
    }
  }
  await api('/load-test/reset', {})
  try {
    const login = await api('/login', { email: f.email, password: f.password })
    hostCookie = login.cookie
    assert(hostCookie)
    const game = (await api<{ id: string; pin: string }>('/games', { assignment_id: f.assignment, accountOnly: verified, monitoring: interactive ? 'strict' : 'off', fullscreenMonitoring: interactive }, hostCookie)).data
    room = game.id
    const action = (action: HostAction) => api('/games/' + room + '/action', { action }, hostCookie)
    const host = connect(room, hostCookie, 'host')
    clients.push(host)
    const registerDrop = (client: Client) => client.socket.on('disconnect', (reason) => {
      if (reason !== 'io client disconnect') socketsDropped++
    })
    registerDrop(host)
    await reserveJoinBudget(count)
    const joined = await Promise.allSettled(f.roster.map(async ({ code, raw }, i) => {
      const start = performance.now()
      const response = await api<{ id: string }>('/join', verified ? { pin: game.pin, useAccount: true } : { pin: game.pin, code },
        verified ? 'qa_student=' + raw : undefined)
      assert.equal(response.data.id, room)
      assert(response.cookie)
      const client = connect(game.id, response.cookie, 'student')
      clients[i + 1] = client
      registerDrop(client)
      await waitFor(() => client.state?.me && client.socket.connected, 'student receives lobby')
      joins.push(performance.now() - start)
      return client
    }))
    if (joined.some((result) => result.status === 'rejected')) {
      for (const result of joined) if (result.status === 'rejected' && !String(result.reason).includes('HTTP ')) failed('join_or_socket')
      throw new Error(`Joined ${joins.length} of ${count} students`)
    }
    const players = clients.slice(1)
    const readyCount = () => host.state?.players.filter((p) => p.connected).length
    await waitFor(() => readyCount() === count, 'all players present in lobby')
    const playerIds = players.map((p) => p.state?.me?.id)
    assert.equal(new Set(playerIds).size, count)
    async function reconnect(indices: number[], locked: boolean) {
      for (const i of indices) {
        plannedDisconnects++
        players[i].socket.disconnect()
        players[i].state = undefined
      }
      await waitFor(() => readyCount() === count - indices.length, 'host sees disconnected students')
      await Promise.all(indices.map(async (i) => {
        const start = performance.now()
        const player = players[i]
        player.socket.connect()
        await waitFor(() => player.socket.connected && player.state?.me, 'player reconnects')
        const state = player.state!
        assert.equal(state.me!.id, playerIds[i])
        assert.equal(Boolean(state.me!.selected?.length), locked)
        reconnects.push(performance.now() - start)
      }))
      await waitFor(() => readyCount() === count, 'host sees reconnected students')
    }

    const sample = players.map((_, i) => i).filter((i) => i % 10 === 0)
    if (guestMix) mixedTrial = await prepareMixed(hostCookie)
    await action('start')
    const answer = async (p: Client, question: string, selected: string[], duplicate = false) => {
      const start = performance.now()
      try {
        const result = await p.socket.timeout(timeLimit).emitWithAck('room:answer', { question, selected })
        if (!duplicate) acks.push(performance.now() - start)
        if (duplicate) {
          assert.equal(result.ok, false, 'Duplicate answer was accepted')
          assert.match(result.error, /already locked|closed/)
          duplicateRejections++
        } else if (!result.ok) {
          failed('answer_rejected')
          throw new Error('Answer rejected: ' + result.error)
        }
      } catch (error) {
        if (!duplicate && !String(error).includes('Answer rejected')) failed('answer_ack')
        throw error
      }
    }
    const selectedFor = (round: number, player: number) => {
      const correct = Boolean((round + player) % 5)
      switch (questions[round].type) {
        case 'puzzle': return correct ? ['first', 'second', 'third'] : ['second', 'first', 'third']
        case 'typed': return [correct ? '1101' : '001101']
        case 'match': return correct ? ['l1:r1', 'l2:r2'] : ['l1:r2', 'l2:r1']
        default: return [correct ? 'yes' : 'no']
      }
    }
    for (const [index, q] of questions.entries()) {
      await waitFor(() => players.every((p) => p.state?.index === index && p.state.phase === 'QUESTION_ACTIVE'), 'question ' + (index + 1))
      assert(!players[0].state?.reveal && players[0].state?.question?.answers.every((a) => !('correct' in a)))
      if (index === 3) await reconnect(sample, false)
      const analytics = interactive && index === 1 ? api('/question-analytics', undefined, hostCookie) : Promise.resolve()
      if (interactive && index === 0) {
        const started = performance.now()
        const prohibited = await host.socket.timeout(timeLimit).emitWithAck('room:integrity', { id: randomUUID(), kind: 'hidden', question: index })
        assert.equal(prohibited, false)
        const signal = async (client: Client, kind: string, id = randomUUID()) => {
          const accepted = await client.socket.timeout(timeLimit).emitWithAck('room:integrity', { id, kind, question: index })
          assert.equal(accepted, true, 'Authorized monitoring event rejected')
          signalAcks++
        }
        await Promise.all(players.map(async (player) => {
          const event = randomUUID()
          await signal(player, 'hidden', event)
          await signal(player, 'hidden', event)
          await signal(player, 'blur')
          await signal(player, 'visible')
          await signal(player, 'copy')
          await signal(player, 'fullscreen-enter')
          await signal(player, 'fullscreen-exit')
        }))
        signalMs = performance.now() - started
      }
      if (q.interaction) {
        const publicValue = players[0].state?.question?.interaction
        assert(publicValue && !('sequences' in publicValue) && !('accepted' in publicValue) && !('pairs' in publicValue))
      }
      const assets = [...new Set([q.image, ...q.answers.map((a) => a.image)].filter((value): value is string => Boolean(value)))]
      const media = Promise.allSettled(players.flatMap((player) => {
        const current = player.state!.question!
        assert.deepEqual(current.answers.map((a) => a.id).sort(), q.answers.map((a) => a.id).sort())
        assert.equal(current.image, q.image)
        for (const option of current.answers) {
          const canonical = q.answers.findIndex((a) => a.id === option.id)
          assert.equal(option.canonicalIndex, canonical)
          assert.equal(option.image, q.answers[canonical].image)
        }
        return assets.map(async (asset) => {
          const start = performance.now()
          const res = await fetch(new URL(asset, target), {
            headers: { ...headers, Cookie: player.cookie }, signal: AbortSignal.timeout(timeLimit), redirect: 'error',
          })
          assert(res.ok && /^image\/(gif|webp)$/.test(res.headers.get('content-type') ?? ''), 'Missing authorized media')
          const bytes = (await res.arrayBuffer()).byteLength
          assert(bytes > 0)
          mediaTimes.push(performance.now() - start)
          mediaBytes += bytes
        })
      }))
      const started = performance.now()
      const sent: number[] = []
      const pending = players.map((player, i) => {
        sent.push(performance.now())
        return answer(player, q.id, selectedFor(index, i))
      })
      pending.push(answer(players[0], q.id, selectedFor(index, 0), true))
      const mixedRound = mixedTrial?.round(index, q, selectedFor(index, (index % 5 === 0 ? 1 : 0)))
      await Promise.all([...pending, mixedRound])
      await analytics
      dispatchSpread.push(Math.max(...sent) - Math.min(...sent))
      answerRounds.push(performance.now() - started)
      await waitFor(() => host.state?.index === index && host.state.phase === 'ANSWER_REVEAL', 'answer reveal')
      if (index === 6) await reconnect(sample, true)
      const round:AnswerSnapshot[]=await db.all<AnswerSnapshot>('SELECT participant_id,question_index,selected,points,correct,elapsed FROM answers WHERE game_id=? AND question_index=?',room,index)
      assert.equal(round.length,count)
      roundAnswers.push(...round)
      assert.equal(host.state?.submitted, count)
      const reveal = host.state?.reveal
      assert.deepEqual(reveal?.correct, q.type === 'poll' || q.interaction ? [] : ['yes'])
      if (q.interaction) assert.deepEqual(reveal?.interaction, q.interaction)
      else for (const selected of ['yes', 'no'])
        assert.equal(reveal?.counts[selected], players.filter((_, i) => selectedFor(index, i)[0] === selected).length)
      await action('next')
      if (q.type !== 'poll') {
        await waitFor(() => host.state?.phase === 'ROUND_LEADERBOARD', 'round leaderboard')
        assert.equal(host.state?.rankings?.length, count)
        const board = host.state!.rankings!.slice(0, 3).map(({ id, rank, score }) => ({ id, rank, score }))
        await waitFor(() => players.every((p) => p.state?.phase === 'ROUND_LEADERBOARD'), 'student leaderboards')
        for (const p of players) {
          assert.deepEqual(p.state!.rankings?.map(({ id, rank, score }) => ({ id, rank, score })), board)
        }
        await action('next')
      }
      for (const result of await media) if (result.status === 'rejected') failed('media')
      console.log(JSON.stringify({ players: count, question: index + 1, answerBurstMs: Math.round(answerRounds.at(-1)!) }))
    }
    await waitFor(() => host.state?.phase === 'FINAL_PODIUM' || host.state?.phase === 'COMPLETED', 'final podium')
    completed = true
    const retention=await db.one<{retain_answers:number}>('SELECT retain_answers FROM games WHERE id=?',room)
    const retained=Boolean(retention?.retain_answers)
    await mixedTrial?.verify()
    const report = (await api<SessionReport>('/reports/' + room, undefined, hostCookie)).data
    if (interactive) {
      const result = (await api<{ rows: { exits: number; copies: number; fullscreenExits: number; incomplete: number }[] }>('/integrity/' + room, undefined, hostCookie)).data
      assert.equal(result.rows.length, count)
      assert(result.rows.every((row) => row.exits === 1 && row.copies === 1 && row.fullscreenExits === 1 && row.incomplete === 0))
      const analytics = (await api<{ total: { eligible: number; submitted: number }; rows: { kind: string; perPair: unknown[] }[] }>('/question-analytics?session=' + room, undefined, hostCookie)).data
      assert.equal(analytics.total.eligible, retained ? count * competitiveCount : 0)
      assert.equal(analytics.total.submitted, retained ? count * competitiveCount : 0)
      if (multimedia && retained) assert.equal(analytics.rows.find((row) => row.kind === 'match')?.perPair.length, 2)
    }
    const board = (await api<Leader[]>('/groups/' + f.group + '/leaderboard', undefined, hostCookie)).data
    const storedAnswers = await db.all<{ participant_id: string; question_index: number; selected: string; points: number; correct: number; elapsed: number }>(
      'SELECT * FROM answers WHERE game_id=? ORDER BY question_index, participant_id', room)
    assert.equal(storedAnswers.length,retained ? roundAnswers.length : 0)
    const persisted=retained?storedAnswers:roundAnswers
    assert.equal(persisted.length, count * questions.length)
    assert.equal(new Set(persisted.map((a) => a.question_index + ':' + a.participant_id)).size, persisted.length)
    const positions = new Map(playerIds.map((id, i) => [id, i]))
    const expected = new Map<string, { score: number; correct: number; correctTime: number }>()
    for (const a of persisted) {
      const q = questions[a.question_index]
      const selected = selectedFor(a.question_index, positions.get(a.participant_id)!)
      assert.deepEqual(JSON.parse(a.selected), selected)
      assert(a.elapsed >= 0 && a.elapsed < q.seconds * 1000, 'Persisted response outside the timer')
      const computed = scoreAnswer(q, selected, a.elapsed)
      assert.equal(a.points, computed.points)
      assert.equal(a.correct, Number(computed.correct))
      const total = expected.get(a.participant_id) ?? { score: 0, correct: 0, correctTime: 0 }
      total.score += a.points
      total.correct += a.correct
      total.correctTime += a.correct ? a.elapsed : 0
      expected.set(a.participant_id, total)
    }
    for (const i of questions.keys()) {
      const elapsed = persisted.filter((a) => a.question_index === i).map((a) => a.elapsed)
      ingressSpread.push(Math.max(...elapsed) - Math.min(...elapsed))
    }
    const order = [...expected].map(([id, total]) => ({ id, ...total, student: f.roster[positions.get(id)!].studentId }))
      .sort((a, b) => compareRank({ ...a, id: a.student }, { ...b, id: b.student }))
    assert.equal(report.rankings.length, count)
    for (const row of report.rankings) {
      assert.equal(row.performance?.version, 1)
      assert.equal(row.performance?.eligible, competitiveCount)
      assert(row.performance?.achievements.some((award) => award.id === 'finisher'))
    }
    assert.equal(board.length, count)
    const saved = await db.all<{ participant_id: string; rank: number; score: number; answered: number }>(
      'SELECT participant_id,rank,score,answered FROM results WHERE game_id=? ORDER BY rank', room)
    assert.deepEqual(saved.map((row) => ({ ...row })), order.map((a, i) => ({ participant_id: a.id, rank: i + 1, score: a.score, answered: competitiveCount })))
    for (const [i, a] of order.entries()) {
      assert.equal(report.rankings[i].id, a.id)
      assert.equal(report.rankings[i].score, a.score)
      assert.equal(board[i].id, a.student)
      assert.equal(board[i].score, a.score)
      assert.equal(board[i].played, 1)
    }
    audit = true
  } catch (error) {
    failure = error instanceof Error ? error.message : 'unknown error'
    // Leave a scored test room intact for inspection. Cancel incomplete games.
    if (room && hostCookie && !completed) try { await api('/games/' + room + '/action', { action: 'cancel' }, hostCookie) } catch { /* already over */ }
  } finally {
    for (const c of [...clients, ...guestSockets]) c?.socket.disconnect()
  }
  const server = (await api('/load-test/metrics')).data
  const functionalPass = audit && duplicateRejections === questions.length && reconnects.length === 2 * Math.ceil(count / 10) &&
    socketsDropped === 0 && Object.keys(failures).length === 0
  const latencyPass = acks.length === count * questions.length &&
    joins.length === count && reconnects.length === 2 * Math.ceil(count / 10) &&
    summary(acks).p95Ms <= 1000 && summary(acks).p99Ms <= 2000 &&
    summary(joins).maxMs <= 15_000 && summary(reconnects).maxMs <= 5000 && summary(ingressSpread).maxMs <= 250
  const pass = functionalPass && latencyPass
  return { count, verified, pass, audit, functionalPass, latencyPass, failure, failures, socketsDropped, plannedDisconnects, duplicateRejections, joins: summary(joins),
    acks: summary(acks), reconnects: summary(reconnects), requests: summary(requests), dispatchSpread: summary(dispatchSpread),
    ingressSpread: summary(ingressSpread), answerRounds: summary(answerRounds), media: summary(mediaTimes), mediaBytes, signalAcks, signalMs: Math.round(signalMs),
    mixed: guestMix ? { soloCompleted: guestCompleted, liveGuests: guestSockets.length, liveGuestAnswers: guestAnswers,
      registeredPracticeCompleted: privateCompleted, guestJoins: summary(guestJoins), guestAnswerAcks: summary(guestAnswerAcks), soloAcks: summary(soloAcks) } : undefined, server }
}

// The guarded endpoint must prove the destination is the same isolated schema
// before any fixtures are written or any load is sent.
const probe = await fetch(new URL('/api/load-test/metrics', target), { headers, redirect: 'error', signal: AbortSignal.timeout(10_000) })
assert.equal(probe.status, 200, 'Refusing to target a service without the staging guard')
assert.equal((await probe.json()).schema, schema, 'Staging schema mismatch')
const db = await openDatabase()
try {
  let failed = false
  for (const count of tiers) {
    const result = await run(db, count)
    console.log(JSON.stringify({ type: 'tier', ...result }))
    if (!result.pass) failed = true
  }
  if (failed) process.exitCode = 1
} finally { await db.close() }
