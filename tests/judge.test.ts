import { it, expect } from 'vitest'
import { compare, evaluate, pin, type Gateway } from '../server/judge-gateway'
import { sprintAttempts } from '../shared/sprint'
import { battleSeats, options, exercise, jobRequest } from '../shared/judge'
import { openDatabase, id } from '../server/db'
import { settings, submit, cycle, addExercise, type Competition } from '../server/online-judge'
const empty: Competition = {
  seat: async () => {
    throw Error()
  },
  finish: async () => {
    throw Error()
  },
  signal: () => {},
}
const p = exercise.parse({
  slug: 'edge',
  title: 'Edge',
  description: 'Add',
  hy: '',
  armenian: '',
  difficulty: 'easy',
  constraints: '',
  topic: 'Math',
  input: 'stdin',
  examples: [{ input: '2 1', output: '3' }],
  hidden: [{ input: '-2 2', output: '0' }],
  ms: 2000,
  mb: 96,
})
const provider: Gateway = {
  pin,
  healthy: true,
  probe: async () => true,
  execute: async () => {
    throw Error('outage')
  },
}
it('compares using the pinned normalization policy and rejects malformed numbers', () => {
  expect(compare('a\n', 'a', { mode: 'exact' })).toBe(false)
  expect(compare('a  \r\n', 'a', { mode: 'lines' })).toBe(true)
  expect(compare('a\nb', 'a b', { mode: 'tokens' })).toBe(true)
  for (const v of ['NaN', '1e900', '0x1', '1.01', '1 1'])
    expect(compare(v, '1', { mode: 'numeric', epsilon: 0.001 })).toBe(false)
  expect(compare('1.00001', '1', { mode: 'numeric', epsilon: 0.001 })).toBe(true)
})
it('uses real outputs as the only grading input and suppresses hidden diagnostics', async () => {
  const result = await evaluate(
    {
      ...provider,
      execute: async (work) => {
        expect(Object.keys(work).sort()).toEqual(['inputs', 'lang', 'mb', 'ms', 'source'])
        return work.inputs.map(() => ({ stdout: '3', stderr: 'private', status: 'Accepted', exit: 0 }))
      },
    },
    'C',
    'fixture',
    '',
    p,
    512,
  )
  expect(result).toEqual({ status: 'Wrong Answer', passed: 1, total: 2, diagnostic: null })
  await expect(
    evaluate({ ...provider, execute: async () => [] }, 'C', 'fixture', '', p, 512),
  ).rejects.toThrow()
})
it('prevents client verdicts and duplicate or competing jobs, reclaims stale leases and bounds retries', async () => {
  const db = await openDatabase(':memory:')
  try {
    const version = await addExercise(db, p, 'library')
    const user = { key: 'synthetic', teacher: false }
    const x = jobRequest.parse({
      language: 'Python',
      source: 'print(3)',
      request: id(),
      kind: 'submit',
      version,
      stdin: '',
    })
    expect(jobRequest.safeParse({ ...x, status: 'Accepted' }).success).toBe(false)
    const job = await submit(db, user, x, empty, provider)
    expect(await submit(db, user, x, empty, provider)).toEqual(job)
    await expect(submit(db, user, { ...x, source: 'different' }, empty, provider)).rejects.toThrow()
    await expect(submit(db, user, { ...x, request: id() }, empty, provider)).rejects.toThrow()
    await db.run("UPDATE judge_jobs SET status='Running',claimed=0")
    await cycle(db, empty, provider)
    await cycle(db, empty, provider)
    expect(await db.all('SELECT status,retries,passed FROM judge_jobs')).toEqual([
      { status: 'Service Unavailable', retries: 1, passed: 0 },
    ])
  } finally {
    await db.close()
  }
})

it('admits a full class, honors lower policy limits and grades work after a long queue wait', async () => {
  const db = await openDatabase(':memory:')
  try {
    const cfg = await settings(db)
    expect(battleSeats(cfg)).toBe(50)
    expect(battleSeats({ ...cfg, queue: 8 })).toBe(8)
    expect(battleSeats({ ...cfg, seats: 4 })).toBe(4)
    expect(options.safeParse({ ...cfg, seats: 51 }).success).toBe(false)
    expect(sprintAttempts('teams', 50)).toBe(25)
    expect(sprintAttempts('solo', 50)).toBe(5)
    expect(sprintAttempts('teams', 4)).toBe(5)
    const version = await addExercise(db, p, 'library')
    const x = jobRequest.parse({
      language: 'Python',
      source: 'print(3)',
      request: id(),
      kind: 'submit',
      version,
      stdin: '',
    })
    const earlier = Date.now() - 15 * 60000
    const { id: key } = await submit(db, { key: 'queued', teacher: false }, x, empty, provider, earlier)
    await cycle(db, empty, {
      ...provider,
      execute: async (work) =>
        work.inputs.map((_, i) => ({ stdout: i ? '0' : '3', stderr: '', status: 'Accepted', exit: 0 })),
    })
    expect(await db.one('SELECT status,received FROM judge_jobs WHERE id=?', key)).toEqual({
      status: 'Accepted',
      received: earlier,
    })
  } finally {
    await db.close()
  }
})
