// Internal only. No outbound executor. Measures persistence and score visibility, not browser RTT.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { openDatabase, id } from '../server/db.ts'
import { addExercise, submit, cycle, settings } from '../server/online-judge.ts'
import { sprintCompetition } from '../server/sprint.ts'
import { pin } from '../server/judge-gateway.ts'
import { seedLearningPreview } from './learning-preview-fixture.ts'
assert(
  process.env.NODE_ENV === 'test' &&
    process.env.DATABASE_BACKEND === 'postgres' &&
    process.env.BR_UNIVERSE === '1' &&
    !process.env.QA_LEARNING_CONTROL,
)
process.env.PG_SCHEMA = 'qa_test_judge' + Date.now()
await seedLearningPreview()
const db = await openDatabase()
const p95 = (xs) => xs.sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1]
const sample = { input: '1', output: '2' }
try {
  const version = await addExercise(
    db,
    {
      slug: 'synthetic',
      title: 'Synthetic',
      description: 'Double',
      hy: '',
      armenian: '',
      constraints: '',
      input: '',
      topic: 'Test',
      difficulty: 'easy',
      examples: [sample],
      hidden: [sample],
      ms: 1000,
      mb: 96,
      policy: { mode: 'exact' },
    },
    'library',
  )
  await db.run(
    "INSERT INTO learning_settings(key,value) VALUES ('wasi-v1',?)",
    JSON.stringify({ ...(await settings(db)), queue: 60, daily: 1000 }),
  )
  const provider = {
    healthy: true,
    pin,
    execute: async ({ inputs }) => {
      await sleep(10)
      return inputs.map(() => ({ status: 'Accepted', exit: 0, stdout: '2' }))
    },
  }
  for (const n of [2, 10, 20, 50, 60]) {
    const room = id(),
      now = Date.now(),
      ack = [],
      read = [],
      board = []
    const state = {
      mode: 'solo',
      cards: [{ version, points: 100 }],
      teams: {},
      capacity: n,
      events: [],
      attempts: {},
      pin,
      languages: ['Python'],
    }
    const users = Array.from({ length: n }, (_, i) => ({
      teacher: false,
      key: 'fixture-coder-' + (i + 1),
    }))
    await db.transaction(async () => {
      await db.run(
        "INSERT INTO code_battles(id,host_account,pin,title,problem,private_tests,profile,languages,minutes,created,starts,ends) VALUES (?,?,'999999','Synthetic',?,'[]','output-v1','[]',5,?,?,?)",
        room,
        users[0].key,
        JSON.stringify(state),
        now,
        now,
        now + 300000,
      )
      for (const u of users)
        await db.run(
          'INSERT INTO code_battle_players(battle_id,account_id,player_id,joined) VALUES(?,?,?,?)',
          room,
          u.key,
          id(),
          now,
        )
    })
    const cpu = process.cpuUsage(),
      start = Date.now()
    await Promise.all(
      users.map(async (u) => {
        await submit(
          db,
          u,
          {
            language: 'Python',
            version,
            request: id(),
            room,
            card: 0,
            kind: 'submit',
            source: 'synthetic',
            stdin: '',
          },
          sprintCompetition,
          provider,
        )
        ack.push(Date.now() - start)
      }),
    )
    for (let i = 0; i < n; i++) {
      await cycle(db, sprintCompetition, provider)
      const at = performance.now()
      const record = await db.one(
        'SELECT problem,(SELECT MAX(finished) FROM judge_jobs WHERE room=?) AS t FROM code_battles WHERE id=?',
        room,
        room,
      )
      read.push(+(performance.now() - at).toFixed(2))
      const events = JSON.parse(record.problem).events
      assert.equal(events.length, i + 1)
      assert.equal(new Set(events.map((e) => e.side)).size, i + 1)
      assert.equal(events.filter((e) => e.first).length, 1)
      assert.equal(
        events.reduce((s, e) => s + e.points, 0),
        100 * (i + 1),
      )
      board.push(Date.now() - record.t)
    }
    const rows = await db.all('SELECT * FROM judge_jobs WHERE room=?', room)
    assert.equal(rows.length, n)
    assert(rows.every((r) => r.status === 'Accepted'))
    const usage = process.cpuUsage(cpu)
    console.log(
      JSON.stringify({
        n,
        ack: p95(ack),
        wait: p95(rows.map((r) => r.claimed - r.received)),
        execute: p95(rows.map((r) => r.duration)),
        finish: p95(rows.map((r) => r.finished - r.received)),
        scoreVisible: p95(board),
        db: p95(read),
        ok: rows.length,
        fail: n - rows.length,
        cpuMs: Math.round((usage.user + usage.system) / 1000),
        wallMs: Date.now() - start,
        rssMiB: Math.round(process.memoryUsage().rss / 1048576),
      }),
    )
  }
} finally {
  await db.close()
}
