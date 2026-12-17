import { expect, it } from 'vitest'
import { openDatabase, id, type DB } from '../server/db'
import { addExercise } from '../server/online-judge'
import { exercise } from '../shared/judge'
import { problemState } from '../shared/problem-progress'
import { pin } from '../server/judge-gateway'
import { progress } from '../server/problem-progress'
import problems from '../server/study-library.json'

const actor = { key: 'learner', teacher: false }
const sample = exercise.parse({
  ...problems[0],
  examples: [{ input: '1 2', output: '3' }],
  hidden: [{ input: '2 4', output: '6' }],
  ms: 1000,
  mb: 96,
})
async function fixture(db: DB) {
  const version = await addExercise(db, sample, 'library')
  let ordinal = 0
  return async (
    status: string,
    overrides: Partial<{
      provider: string
      kind: string
      passed: number
      total: number
      version: string
      role: string
      room: string
    }> = {},
  ) => {
    const seq = ++ordinal
    const j = {
      kind: 'submit',
      provider: pin,
      version,
      passed: status === 'Accepted' ? 2 : 0,
      total: 2,
      role: 'student',
      room: null,
      ...overrides,
    }
    await db.run(
      `INSERT INTO judge_jobs(id,actor,role,kind,version,language,source,stdin,digest,provider,received,ordinal,status,finished,passed,total,room,card,side)
     VALUES(?,?,?,?,?,'Python','','','fixture',?,?,?,?,?,?,?,?,0,'team1')`,
      'job' + seq,
      actor.key,
      j.role,
      j.kind,
      j.version,
      j.provider,
      seq,
      seq,
      status,
      100 + seq,
      j.passed,
      j.total,
      j.room,
    )
    return 'job' + seq
  }
}
it('reconstructs valid historical attempts, retaining first solve and one problem across versions', async () => {
  const db = await openDatabase(':memory:')
  try {
    const add = await fixture(db)
    expect(problemState((await progress(db, actor)).records[0])).toBe('todo')
    for (const status of [
      'Queued',
      'Running',
      'Executed',
      'Service Unavailable',
      'Expired',
      'Internal Judge Error',
      'Cancelled',
    ])
      await add(status)
    await add('Accepted', { kind: 'run' })
    await add('Accepted', { provider: 'mock' })
    await add('Accepted', { passed: 1 })
    await add('Accepted', { passed: 1, total: 1 })
    await add('Accepted', { version: await addExercise(db, sample, 'private-owner') })
    expect((await progress(db, actor)).records).toEqual([])
    for (const status of [
      'Wrong Answer',
      'Compilation Error',
      'Runtime Error',
      'Time Limit Exceeded',
      'Memory Limit Exceeded',
      'Output Limit Exceeded',
    ])
      await add(status)
    const before = (await progress(db, actor)).records[0]
    expect(before.attempts).toBe(6)
    expect(problemState(before)).toBe('attempted')
    await add('Accepted')
    const first = (await progress(db, actor)).records[0]
    expect(problemState(first)).toBe('solved')
    const version = await addExercise(db, { ...sample, description: 'Revised explanation' }, 'library')
    const [, last] = await Promise.all([add('Accepted', { version }), add('Accepted', { version })])
    await add('Wrong Answer', { version })
    const state = await progress(db, actor)
    expect(state.records).toEqual([
      {
        slug: sample.slug,
        attempts: 10,
        accepted: 3,
        first_solved: first.first_solved,
        last_solution: last,
      },
    ])
    expect(await progress(db, actor)).toEqual(state)
    expect((await progress(db, { ...actor, teacher: true })).records).toEqual([])
    expect((await progress(db, { key: 'someone-else', teacher: false })).records).toEqual([])
  } finally {
    await db.close()
  }
})
it('keeps live, frozen and pending competitions private and awards only the submitting teammate', async () => {
  const db = await openDatabase(':memory:')
  try {
    const add = await fixture(db)
    await db.run(
      "INSERT INTO lecturers(id,email,name,password) VALUES ('host','host@fixture.invalid','Host','fictional')",
    )
    for (const name of ['learner', 'peer']) {
      await db.run("INSERT INTO students VALUES (?,'host',?,'Test',?,0,?,0,0)", name, name, name, name)
      await db.run(
        'INSERT INTO student_accounts(student_id,email,password,created,verified_at) VALUES (?,?,?,1,1)',
        name,
        name + '@fixture.invalid',
        'fake',
      )
    }
    const room = id()
    await db.run(
      `INSERT INTO code_battles(id,host_account,pin,title,problem,private_tests,profile,languages,minutes,created,starts,ends)
     VALUES (?,'learner','012345','Contest','{"freeze":0,"pending":1}','[]','output-v1','[]',1,1,2,?)`,
      room,
      Date.now() + 60000,
    )
    for (const name of ['learner', 'peer'])
      await db.run('INSERT INTO code_battle_players VALUES (?,?,?,1,1)', room, name, name)
    await add('Accepted', { room })
    expect(await progress(db, actor)).toMatchObject({ restricted: true, records: [] })
    await db.run('UPDATE code_battles SET ends=999 WHERE id=?', room)
    expect((await progress(db, actor)).records).toEqual([])
    await db.run('UPDATE code_battles SET problem=? WHERE id=?', '{"pending":0}', room)
    expect(await progress(db, actor)).toMatchObject({ restricted: false, records: [{ accepted: 1 }] })
    expect((await progress(db, { key: 'peer', teacher: false })).records).toEqual([])
    await db.run('UPDATE code_battles SET cancelled=999 WHERE id=?', room)
    expect((await progress(db, actor)).records).toEqual([])
  } finally {
    await db.close()
  }
})
