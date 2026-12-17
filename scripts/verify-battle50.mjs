// Private loopback only. Uses the isolated test fixture and real worker.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { learningPreview as users } from './learning-preview-fixture.ts'
import { io } from 'socket.io-client'
assert(process.env.NODE_ENV === 'development' && process.env.BYTERIVAL_LEARNING_FIXTURE === '1')
assert(process.env.DATABASE_BACKEND === 'postgres' && !process.env.DATABASE_URL)
const pg = new URL(process.env.DATABASE_URL_UNPOOLED || '')
assert(
  pg.hostname === '127.0.0.1' &&
    pg.pathname === '/quizarena_loadtest' &&
    /^qa_test_[a-z0-9]+$/.test(process.env.PG_SCHEMA || ''),
)
const base = 'http://127.0.0.1:54841/api/'
async function login(email, role = 'student') {
  const res = await fetch(base + (role === 'student' ? 'student/' : '') + 'login', {
    method: 'POST',
    headers: { origin: 'http://localhost:54843', 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: users.password }),
  })
  assert(res.ok, 'login ' + res.status)
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
  const call = async (path, data, expect = 200) => {
    const r = await fetch(base + 'learning/' + path.replace('@', role), {
      method: data ? 'POST' : 'GET',
      headers: { cookie, origin: 'http://localhost:54843', 'content-type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    })
    const out = await r.json()
    assert.equal(r.status, expect, path + ' ' + (out.error || ''))
    return out
  }
  return Object.assign(call, { cookie })
}
const teacher = await login(users.lecturer, 'lecturer')
const api = 'judge/@',
  battle = 'sprints/@'
const info = await teacher(api)
assert(info.ready && info.cfg.seats >= 50 && info.cfg.queue >= 50)
const version = info.catalog.find((x) => x.slug === 'signal-desk-total-frames').version
const clients = []
for (let i = 1; i <= 51; i += 3)
  clients.push(
    ...(await Promise.all(
      [i, i + 1, i + 2].map((n) => login('coder' + n + '@learning-preview.invalid')),
    )),
  )
const players = clients.slice(0, 50)
await Promise.all(players.map(async (p) => assert((await p(api + '/availability')).ready)))
async function acceptedByPlayer() {
  return Promise.all(
    players.map(
      async (p) =>
        (await p(api + '/progress')).records.find((row) => row.slug === 'signal-desk-total-frames')
          ?.accepted ?? 0,
    ),
  )
}
const before = await acceptedByPlayer()
const mode = process.argv.includes('--teams') ? 'teams' : 'solo'
const x = {
  title: 'Fixture 50',
  mode,
  capacity: 50,
  group: users.group,
  minutes: 1,
  chain: true,
  tasks: [],
  judged: { languages: ['Python', 'C', 'C++'], mystery: false, tasks: [{ version, points: 250 }] },
}
await teacher(battle + '/create', { ...x, capacity: 51 }, 400)
const { id } = await teacher(battle + '/create', x)
const room = battle + '/' + id
const { pin } = await teacher(room)
const since = Date.now()
await Promise.all(
  players.map(async (p, i) =>
    assert.equal((await p(battle + '/join', { pin, team: (i % 2) + 1 })).id, id),
  ),
)
console.log(mode, 'joined', players.length, Date.now() - since, 'ms')
await clients[50](battle + '/join', { pin, team: 1 }, 409)
let drops = 0,
  errors = 0
const sockets = players.map((p) =>
  io('http://127.0.0.1:54841/sprints', {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    auth: { role: 'student', key: id },
    extraHeaders: { Cookie: p.cookie, Origin: 'http://localhost:54843' },
  }),
)
const updates = players.map(() => 0)
try {
  await Promise.all(
    sockets.map(
      (s, i) =>
        new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(Error('socket timeout')), 10000)
          s.once('connect', () => {
            clearTimeout(t)
            resolve()
          }).once('connect_error', reject)
          s.on('disconnect', () => drops++)
          s.on('refresh', () => {
            updates[i]++
            players[i](room).catch(() => errors++)
          })
        }),
    ),
  )
  await Promise.all(players.map((p) => p(room, { op: 'ready' })))
  const lobby = await teacher(room)
  assert.equal(lobby.members.length, 50)
  assert(lobby.members.every((m) => m.ready))
  if (mode === 'teams')
    for (const team of [1, 2]) assert.equal(lobby.members.filter((m) => m.team === team).length, 25)
  await teacher(room, { op: 'start' })
  const countdown = await teacher(room)
  await sleep(
    (process.argv.includes('--late') ? countdown.end - 3500 : countdown.start + 250) - Date.now(),
  )
  const started = Date.now()
  const tickets = players.map((_, i) => {
    const language = i % 5 === 0 ? 'C++' : i % 5 === 1 ? 'C' : 'Python'
    const source =
      language === 'C++'
        ? '#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b<<"\\n";} // ' + i
        : language === 'C'
          ? '#include <stdio.h>\nint main(){long long a,b;scanf("%lld%lld",&a,&b);printf("%lld\\n",a+b);} // ' +
            i
          : 'print(sum(map(int,input().split()))) # ' + i
    return {
      room: id,
      card: 0,
      version,
      language,
      source,
      stdin: '',
      request: randomUUID(),
      kind: 'submit',
    }
  })
  const jobs = await Promise.all(
    players.map(async (p, i) => ({ ...(await p(api, tickets[i], 202)), ack: Date.now() - started })),
  )
  assert.equal(new Set(jobs.map((j) => j.id)).size, 50)
  assert.equal((await players[0](api, tickets[0], 202)).id, jobs[0].id)
  const acks = jobs.map((j) => j.ack).sort((a, b) => a - b)
  console.log('50 tickets p95/max ms', acks[47], acks[49])
  const results = await Promise.all(
    players.map(async (p, i) => {
      while (Date.now() - started < 1800000) {
        const j = await p(api + '/' + jobs[i].id)
        if (!['Queued', 'Running'].includes(j.status)) return j
        if (j.status === 'Queued') assert(j.position >= 1 && j.position <= 60)
        await sleep(Math.min(8000, 1000 + (j.position || 0) * 120))
      }
      throw Error('judge timeout')
    }),
  )
  const final = await teacher(room)
  console.log(
    'elapsed ms',
    Date.now() - started,
    'phase',
    final.phase,
    'results',
    Object.fromEntries(
      [...new Set(results.map((j) => j.status))].map((s) => [
        s,
        results.filter((j) => j.status === s).length,
      ]),
    ),
    'min refreshes',
    Math.min(...updates),
    'drops',
    drops,
    'errors',
    errors,
  )
  const sides = mode === 'solo' ? 50 : 2
  assert.equal(results.filter((j) => j.status === 'Accepted').length, sides)
  assert(
    results.every(
      (j) =>
        j.passed === j.total &&
        j.total > 0 &&
        j.received < countdown.end &&
        (j.status === 'Accepted' || (mode === 'teams' && j.status === 'Cancelled')),
    ),
  )
  assert.equal(final.phase, 'finished')
  assert.equal(final.pending, 0)
  assert.equal(final.events.length, sides)
  assert.equal(new Set(final.events.map((e) => e.side)).size, sides)
  assert.equal(final.events.filter((e) => e.first).length, 1)
  assert.equal(final.scores.length, sides)
  assert(
    final.scores.every(
      (s, i) => s.count === 1 && s.points === 250 && (!i || s.last >= final.scores[i - 1].last),
    ),
  )
  assert.deepEqual(
    final.scores.map((s) => s.last),
    results
      .filter((j) => j.status === 'Accepted')
      .map((j) => j.received - countdown.start)
      .sort((a, b) => a - b),
  )
  assert.equal(final.reports.length, 50)
  const after = await acceptedByPlayer()
  assert.deepEqual(
    after,
    before.map((n, i) => n + Number(results[i].status === 'Accepted')),
  )
  console.log('PASS individual progress credited only to accepted authors', sides)
  assert.equal(drops + errors, 0)
  assert(Math.min(...updates) > 0)
  console.log(
    'PASS',
    mode,
    'points',
    sides * 250,
    'case checks',
    results.reduce((s, j) => s + j.total, 0),
  )
} finally {
  for (const s of sockets) s.disconnect()
}
