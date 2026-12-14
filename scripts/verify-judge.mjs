// Private loopback only. Uses the isolated test fixture and real worker.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { learningPreview as users } from './learning-preview-fixture.ts'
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
  return async (path, data, expect = 200) => {
    const r = await fetch(base + 'learning/' + path.replace('@', role), {
      method: data ? 'POST' : 'GET',
      headers: { cookie, origin: 'http://localhost:54843', 'content-type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    })
    const out = await r.json()
    assert.equal(r.status, expect, path + ' ' + (out.error || ''))
    return out
  }
}
const a = await login(users.student),
  b = await login(users.independent)
const api = 'judge/@',
  battle = 'sprints/@'
const { catalog, ready } = await a(api)
assert.equal(catalog.length, 150)
assert(ready)
const version = catalog.find((x) => x.slug === 'signal-desk-total-frames').version
const source = 'print(sum(map(int,input().split())))'
async function job(client, x) {
  const ticket = {
    request: randomUUID(),
    language: 'Python',
    kind: 'submit',
    source,
    stdin: '',
    version,
    ...x,
  }
  const { id } = await client(api, ticket, 202)
  assert.equal((await client(api, ticket, 202)).id, id)
  for (let i = 0; i < 150; i++) {
    const j = await client(api + '/' + id)
    if (!['Running', 'Queued'].includes(j.status)) {
      console.log(j.kind, j.language, j.status, j.passed, j.total, j.duration)
      if (j.kind === 'submit') assert.equal(j.diagnostic, null)
      return j
    }
    await sleep(400)
  }
  throw Error('timeout')
}
if (process.argv.includes('--practice')) {
  const r = await job(a, {})
  assert.equal(r.status, 'Accepted')
  assert.equal(r.total, 19)
  for (const [language, code] of [
    ['C', '#include <stdio.h>\nint main(){long long a,b;scanf("%lld%lld",&a,&b);printf("%lld",a+b);}'],
    ['C++', '#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b;}'],
  ])
    assert.equal((await job(a, { language, source: code })).status, 'Accepted')
  assert(
    (await (await login(users.student))(api + '/history')).some(
      (j) => j.id === r.id && j.status === 'Accepted',
    ),
  )
  await b(api + '/' + r.id, null, 404)
  assert.equal((await job(a, { source: 'print(11)' })).status, 'Wrong Answer')
  for (const [language, code, stdin, out] of [
    [
      'C',
      '#include <stdio.h>\nint main(){int a,b;scanf("%d%d",&a,&b);printf("%d",a+b);fprintf(stderr,"ok");}',
      '22 20',
      '42',
    ],
    [
      'C++',
      '#include <algorithm>\n#include <iostream>\nint main(){int a[4];for(auto&x:a)std::cin>>x;std::sort(a,a+4);for(int x:a)std::cout<<x<<" ";}',
      '9 3 7 1',
      '1 3 7 9',
    ],
    ['Python', source, '11 10 21', '42'],
  ]) {
    const j = await job(a, { language, source: code, kind: 'run', stdin })
    assert.equal(j.status, 'Executed')
    const diag = JSON.parse(j.diagnostic)
    assert.equal(diag.stdout.trim(), out)
    if (language === 'C') assert.equal(diag.stderr, 'ok')
    console.log('stdout', out)
  }
  for (const [language, code, result] of [
    ['C', 'int main(){syntax}', 'Compilation Error'],
    ['Python', 'raise ValueError()', 'Runtime Error'],
    ['Python', 'while True: pass', 'Time Limit Exceeded'],
    ['Python', 'print("x"*8900)', 'Output Limit Exceeded'],
  ]) {
    assert.equal((await job(b, { language, source: code, kind: 'run' })).status, result)
  }
} else {
  const teacher = await login(users.lecturer, 'lecturer')
  if (process.argv.includes('--ctf')) {
    const { id: problem } = await teacher(
      'battles/@/problems',
      {
        title: 'Add for challenge',
        difficulty: 'easy',
        description: 'Add two integers.',
        examples: [{ input: '2 3', output: '5' }],
        hidden: [{ input: '0 -1', output: '-1' }],
      },
      201,
    )
    const { id: check } = await teacher(
      api + '/custom',
      { problem, source, language: 'Python', request: randomUUID() },
      202,
    )
    for (let i = 0; i < 100; i++) {
      if ((await teacher(api + '/' + check)).status === 'Accepted') break
      await sleep(400)
    }
    const next = (await teacher(api)).catalog.find((v) => v.slug === 'custom-' + problem).version
    assert(!(await a(api)).catalog.some((v) => v.version === next))
    const { id } = await teacher(battle + '/create', {
      title: 'Challenge board',
      mode: 'solo',
      capacity: 4,
      minutes: 4,
      chain: true,
      group: users.group,
      tasks: [],
      judged: {
        languages: ['Python'],
        mystery: true,
        tasks: [
          { version, points: 100 },
          { version: next, points: 250 },
        ],
      },
    })
    const room = battle + '/' + id
    const { pin } = await teacher(room)
    const seats = await Promise.all(
      [5, 6, 7, 8].map((n) => login('coder' + n + '@learning-preview.invalid')),
    )
    for (const p of seats) {
      await p(battle + '/join', { pin, team: 1 })
      await p(room, { op: 'ready' })
    }
    await teacher(room, { op: 'start' })
    await sleep(5300)
    assert.equal((await seats[0](room)).cards[1].title, 'Mystery')
    await seats[0](
      api,
      {
        version: next,
        card: 1,
        room: id,
        kind: 'submit',
        source,
        language: 'Python',
        request: randomUUID(),
        stdin: '',
      },
      409,
    )
    const first = await Promise.all(seats.map((p) => job(p, { room: id, card: 0 })))
    assert(first.every((j) => j.status === 'Accepted'))
    assert.equal((await seats[0](room)).cards[1].open.version, next)
    await job(seats[0], { version: next, room: id, card: 1 })
    await teacher(room, { op: 'finish' })
    const end = await teacher(room)
    assert.equal(end.events.filter((e) => e.first).length, 2)
    assert.equal(end.scores[0].points, 350)
    assert.equal(end.reports.length, 5)
    console.log(
      'CTF custom challenge, mystery, unlock, 4 concurrent real submissions, first blood, reports OK',
    )
    process.exit(0)
  }
  const group = process.argv.includes('--teams')
  const seats = group
    ? await Promise.all([1, 2, 3, 4].map((n) => login('coder' + n + '@learning-preview.invalid')))
    : [a, b]
  const owner = group ? teacher : a
  const x = {
    title: 'Fixture challenge',
    mode: group ? 'teams' : 'duel',
    capacity: seats.length,
    minutes: 4,
    chain: true,
    group: group ? users.group : '',
    tasks: [],
    judged: { languages: ['Python'], mystery: true, tasks: [{ version, points: 250 }] },
  }
  const { id } = await owner(battle + '/create', x)
  const room = battle + '/' + id
  const { pin } = await owner(room)
  if (group) await b(battle + '/join', { pin, team: 1 }, 403)
  for (const [i, p] of seats.entries()) {
    if (group || i > 0) await p(battle + '/join', { pin, team: i < 2 ? 1 : 2 })
    await p(room, { op: 'ready' })
  }
  await owner(room, { op: 'start' })
  await sleep(5400)
  if (group) await teacher(room, { op: 'freeze' })
  await seats[0](room, { op: 'submit', message: '1 2 3', card: 0, request: randomUUID() }, 409)
  const jobs = await Promise.all(seats.slice(0, group ? 2 : 1).map((p) => job(p, { room: id, card: 0 })))
  assert.equal(jobs.filter((j) => j.status === 'Accepted').length, 1)
  const result = await owner(room)
  assert.equal(result.scores[0].points, 250)
  assert.equal(result.events.length, 1)
  assert.equal(result.events[0].first, true)
  if (group) {
    assert.equal((await seats[2](room)).scores[0].points, 0)
    await owner(room, { op: 'finish' })
  }
  const end = await seats[1](room)
  assert.equal(end.phase, 'finished')
  assert.equal(end.scores[0].points, 250)
  if (!group) {
    const replay = await owner(room + '/rematch', {})
    assert.equal((await owner(battle + '/' + replay.id)).phase, 'lobby')
    await owner(battle + '/' + replay.id, { op: 'cancel' })
  }
  console.log(x.mode, 'ready, countdown, actual acceptance, first blood, final standings OK')
}
