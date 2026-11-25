import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { calculateStreak, compareRank, quizIssue, scoreAnswer, type Question } from '../shared/model'
import { leaderboard, report } from '../server/academy'
import { csv, validOrigin } from '../server/http'
import { hash, openDatabase, passwordHash, verifyPassword, type DB } from '../server/db'
import { GameEngine } from '../server/game'

const question: Question = {
  id: 'question-1',
  text: 'Ո՞րն է ճիշտ պատասխանը։',
  type: 'single',
  seconds: 20,
  points: 1000,
  mode: 'speed',
  shuffle: true,
  explanation: 'The first option is correct.',
  code: 'const answer = 1',
  answers: [
    { id: 'one', text: 'First', correct: true },
    { id: 'two', text: 'Second', correct: false },
    { id: 'three', text: 'Third', correct: false },
  ],
}
let db: DB | undefined
let fixtureDirectory: string | undefined
afterEach(() => {
  db?.connection.close()
  db = undefined
  if (fixtureDirectory) {
    rmSync(fixtureDirectory, { recursive: true, force: true })
    fixtureDirectory = undefined
  }
})
function fixture(file = ':memory:') {
  db = openDatabase(file)
  for (const [owner, course] of [
    ['teacher', 'course'],
    ['other-teacher', 'other-course'],
  ]) {
    db.run(
      'INSERT INTO lecturers(id,email,name,password) VALUES (?,?,?,?)',
      owner,
      `${owner}@local.test`,
      owner,
      'test',
    )
    db.run(
      'INSERT INTO courses(id,owner,title,color,artwork) VALUES (?,?,?,?,?)',
      course,
      owner,
      'Course',
      '#6d48ec',
      'code',
    )
  }
  db.run(
    'INSERT INTO groups(id,course_id,name,color) VALUES (?,?,?,?)',
    'first',
    'course',
    'First',
    '#6d48ec',
  )
  db.run(
    'INSERT INTO groups(id,course_id,name,color) VALUES (?,?,?,?)',
    'second',
    'course',
    'Second',
    '#6d48ec',
  )
  for (let i = 1; i <= 5; i++) {
    db.run(
      'INSERT INTO students VALUES (?,?,?,?,?,?,?,?,?)',
      `student-${i}`,
      'teacher',
      'Test',
      `Player ${i}`,
      `Test Player ${i}`,
      i,
      hash(`CODE${i}`),
      0,
      1000,
    )
  }
  for (const [group, students] of [
    ['first', [1, 2, 3, 4]],
    ['second', [1, 5]],
  ] as const) {
    for (const i of students)
      db.run('INSERT INTO memberships VALUES (?,?,?,0)', group, `student-${i}`, 1000)
  }
  db.run(
    `INSERT INTO quizzes VALUES ('quiz','teacher','course','Original title','',NULL,?,'published',?)`,
    JSON.stringify([question]),
    1000,
  )
  for (const [assignment, group] of [
    ['assignment', 'first'],
    ['separate', 'first'],
    ['outside', 'second'],
  ]) {
    db.run('INSERT INTO assignments VALUES (?,?,?,?,?)', assignment, group, 'quiz', assignment, 1000)
  }
  const clock = { now: 1000 }
  const engine = new GameEngine(db, () => clock.now, 100)
  return { db, engine, clock }
}
function complete(engine: GameEngine, game: string) {
  engine.action(game, 'teacher', 'reveal')
  engine.action(game, 'teacher', 'next')
  engine.action(game, 'teacher', 'next')
}

describe('scoring and input protection', () => {
  it('applies the configured speed formula and accuracy-only mode', () => {
    expect(scoreAnswer(question, ['one'], 0)).toEqual({ correct: true, points: 1000 })
    expect(scoreAnswer(question, ['one'], 5000).points).toBe(875)
    expect(scoreAnswer(question, ['one'], 10000).points).toBe(750)
    expect(scoreAnswer(question, ['one'], 15000).points).toBe(625)
    expect(scoreAnswer(question, ['one'], 20000).points).toBe(500)
    expect(scoreAnswer(question, ['one'], -500).points).toBe(1000)
    expect(scoreAnswer({ ...question, mode: 'accuracy' }, ['one'], 19000).points).toBe(1000)
    expect(scoreAnswer(question, ['two'], 100).points).toBe(0)
  })
  it('uses exact sets for multiple choice and rejects duplicate or unknown selections', () => {
    const multiple = {
      ...question,
      type: 'multiple' as const,
      answers: question.answers.map((a, i) => ({ ...a, correct: i < 2 })),
    }
    expect(scoreAnswer(multiple, ['two', 'one'], 0).correct).toBe(true)
    expect(scoreAnswer(multiple, ['two'], 0).correct).toBe(false)
    expect(scoreAnswer(multiple, ['two', 'one', 'three'], 0).correct).toBe(false)
    expect(() => scoreAnswer(multiple, ['one', 'one'], 0)).toThrow()
    expect(() => scoreAnswer(multiple, ['phantom'], 0)).toThrow()
    expect(() => scoreAnswer(question, ['one', 'two'], 0)).toThrow()
    expect(quizIssue({ questions: [{ ...multiple, answers: question.answers }] })).toContain(
      'two correct',
    )
    expect(quizIssue({ questions: [] })).toContain('Add at least one')
  })
  it('breaks ranking ties deterministically and resets streaks at unanswered rounds', () => {
    const field = { score: 1, correct: 1, correctTime: 1 }
    expect(compareRank({ ...field, id: 'a' }, { ...field, id: 'b' })).toBeLessThan(0)
    expect(compareRank({ ...field, id: 'a', correctTime: 2 }, { ...field, id: 'b' })).toBeGreaterThan(0)
    expect(
      compareRank({ ...field, id: 'a', correct: 2 }, { ...field, id: 'b', correctTime: 0 }),
    ).toBeLessThan(0)
    expect(
      calculateStreak(
        [
          { question_index: 0, correct: 1 },
          { question_index: 2, correct: 1 },
        ],
        2,
        new Set(),
      ),
    ).toBe(1)
    expect(
      calculateStreak(
        [
          { question_index: 0, correct: 1 },
          { question_index: 2, correct: 1 },
        ],
        2,
        new Set([1]),
      ),
    ).toBe(2)
  })
  it('salts passwords, validates origins and escapes CSV formulas', () => {
    const a = passwordHash('a long password')
    const b = passwordHash('a long password')
    expect(a).not.toBe(b)
    expect(verifyPassword('a long password', a)).toBe(true)
    expect(verifyPassword('wrong', a)).toBe(false)
    expect(validOrigin('http://localhost:5173', 'localhost:5173')).toBe(true)
    expect(validOrigin('https://outside.test', 'localhost:5173')).toBe(false)
    expect(csv([['=SUM(1)', 'safe "text"', -5]])).toBe(`"'=SUM(1)","safe ""text""","-5"`)
  })
})

describe('persistent multiplayer', () => {
  it('verifies memberships, unique PINs, guest rules and participant identity', () => {
    const { engine } = fixture()
    const a = engine.create('teacher', 'assignment', true, false)
    const b = engine.create('teacher', 'outside', true, false)
    expect(a.pin).toMatch(/^\d{6}$/)
    expect(a.pin).not.toBe(b.pin)
    expect(() => engine.join({ pin: a.pin, code: 'CODE-5' })).toThrow('invalid')
    expect(() => engine.join({ pin: b.pin, code: 'CODE-2' })).toThrow('invalid')
    expect(() => engine.join({ pin: a.pin, guest: 'Guest' })).toThrow('invalid')
    expect(() => engine.create('other-teacher', 'assignment', true, false)).toThrow()
    const p = engine.join({ pin: a.pin, code: 'CODE-1' })
    const p2 = engine.join({ pin: a.pin, code: 'CODE-1' }, () => p.raw)
    expect(p2.raw).toBe(p.raw)
    const p3 = engine.join({ pin: a.pin, code: 'CODE-1' })
    expect(engine.player(a.id, p.raw)).toBeUndefined()
    expect(engine.player(a.id, p3.raw)?.student_id).toBe('student-1')
    expect(engine.participants(a.id)).toHaveLength(1)
    expect(engine.player(b.id, p3.raw)).toBeUndefined()
    expect(() => engine.action(a.id, 'other-teacher', 'start')).toThrow('not found')
    engine.action(a.id, 'teacher', 'lock')
    expect(() => engine.join({ pin: a.pin, code: 'CODE-2' })).toThrow('no longer accepting')
    engine.action(a.id, 'teacher', 'remove', engine.participants(a.id)[0].id)
    expect(() => engine.join({ pin: a.pin, code: 'CODE-1' })).toThrow('removed')
    const guest = engine.create('teacher', 'assignment', false, true)
    expect(engine.join({ pin: guest.pin, guest: 'Guest' }).gameId).toBe(guest.id)
  })
  it('protects answers, rejects duplicate and late submissions, closes and ranks', () => {
    const { engine, clock } = fixture()
    const game = engine.create('teacher', 'assignment', true, false)
    const p = engine.join({ pin: game.pin, code: 'CODE-1' })
    const p2 = engine.join({ pin: game.pin, code: 'CODE-2' })
    engine.join({ pin: game.pin, code: 'CODE-3' })
    engine.action(game.id, 'teacher', 'start')
    expect(
      engine.state(engine.game(game.id)!, { role: 'host', id: 'teacher' }, new Set()).question,
    ).toBeUndefined()
    clock.now += 100
    engine.advance()
    const first = engine.state(engine.game(game.id)!, { role: 'host', id: 'teacher' }, new Set())
    expect(first.question?.answers).toHaveLength(3)
    expect(first.reveal).toBeUndefined()
    expect(first.question?.answers[0]).not.toHaveProperty('correct')
    expect(first.question).not.toHaveProperty('explanation')
    expect(() => engine.answer(game.id, 'unauthorized', 'question-1', ['one'])).toThrow('unavailable')
    expect(() => engine.answer(game.id, p.raw, 'stale', ['one'])).toThrow('changed')
    clock.now += 5000
    engine.answer(game.id, p.raw, 'question-1', ['one'])
    expect(() => engine.answer(game.id, p.raw, 'question-1', ['one'])).toThrow('already locked')
    clock.now += 5000
    engine.answer(game.id, p2.raw, 'question-1', ['one'])
    const me = engine.state(
      engine.game(game.id)!,
      { role: 'student', id: engine.player(game.id, p.raw)!.id },
      new Set(),
    ).me
    expect(me?.selected).toEqual(['one'])
    expect(me?.correct).toBeUndefined()
    expect(me?.score).toBe(0)
    clock.now += 10000
    expect(() => engine.answer(game.id, p2.raw, 'question-1', ['one'])).toThrow('closed')
    engine.advance()
    expect(engine.game(game.id)?.phase).toBe('QUESTION_CLOSED')
    clock.now += 350
    engine.advance()
    const reveal = engine.state(engine.game(game.id)!, { role: 'host', id: 'teacher' }, new Set()).reveal
    expect(reveal?.correct).toEqual(['one'])
    expect(reveal?.counts.one).toBe(2)
    engine.action(game.id, 'teacher', 'next')
    let state = engine.state(engine.game(game.id)!, { role: 'host', id: 'teacher' }, new Set())
    expect(state.rankings?.map((r) => r.score)).toEqual([875, 750, 0])
    expect(state.rankings?.[0]).not.toHaveProperty('student')
    engine.action(game.id, 'teacher', 'next')
    state = engine.state(engine.game(game.id)!, { role: 'host', id: 'teacher' }, new Set())
    expect(state.phase).toBe('FINAL_PODIUM')
    expect(state.rankings?.map((r) => r.rank)).toEqual([1, 2, 3])
    clock.now += 7000
    engine.advance()
    expect(engine.game(game.id)?.phase).toBe('COMPLETED')
  })
  it('preserves frozen content, excludes practice and replays, and isolates group scores', () => {
    fixtureDirectory = mkdtempSync(join(tmpdir(), 'qa-unit-'))
    const file = join(fixtureDirectory, 'fixture.sqlite')
    const { db: connection, engine, clock } = fixture(file)
    const initial = engine.create('teacher', 'assignment', true, false)
    connection.run(
      'UPDATE quizzes SET title=?,questions=? WHERE id=?',
      'Later title',
      JSON.stringify([{ ...question, text: 'Later prompt' }]),
      'quiz',
    )
    function play(assignment: string, ranked = true, existing?: { id: string; pin: string }) {
      clock.now += 1000
      const game = existing ?? engine.create('teacher', assignment, ranked, false)
      const p = engine.join({ pin: game.pin, code: 'CODE-1' })
      engine.join({ pin: game.pin, code: assignment === 'outside' ? 'CODE-5' : 'CODE-2' })
      engine.action(game.id, 'teacher', 'start')
      clock.now += 100
      engine.advance()
      clock.now += 5000
      engine.answer(game.id, p.raw, 'question-1', ['one'])
      complete(engine, game.id)
      return game
    }
    play('assignment', true, initial)
    expect(report(connection, 'teacher', initial.id).questions[0].text).toBe(question.text)
    expect(report(connection, 'teacher', initial.id).session.title).toBe('Original title')
    expect(() => report(connection, 'other-teacher', initial.id)).toThrow()
    const replay = play('assignment')
    play('separate', false)
    expect(leaderboard(connection, 'first')[0].score).toBe(875)
    expect(leaderboard(connection, 'second')).toEqual([])
    play('outside')
    expect(leaderboard(connection, 'second')[0].score).toBe(875)
    expect(leaderboard(connection, 'first')[0].score).toBe(875)
    const additional = play('separate')
    expect(leaderboard(connection, 'first')[0].score).toBe(1750)
    engine.action(additional.id, 'teacher', 'finish')
    expect(
      connection.one<{ count: number }>(
        'SELECT count(*) AS count FROM results WHERE game_id=?',
        additional.id,
      )?.count,
    ).toBe(2)
    connection.run('UPDATE games SET invalidated=1 WHERE id=?', initial.id)
    expect(leaderboard(connection, 'first')[0].score).toBe(1750)
    expect(report(connection, 'teacher', replay.id).session.title).toBe('Later title')
    expect(leaderboard(connection, 'first', clock.now + 1)).toEqual([])
    connection.connection.close()
    db = openDatabase(file)
    expect(leaderboard(db, 'first')[0].score).toBe(1750)
    expect(report(db, 'teacher', initial.id).questions[0].text).toBe(question.text)
  })
  it('recovers a persisted intro deadline and excludes a zero-round early finish', () => {
    const { db, engine, clock } = fixture()
    const game = engine.create('teacher', 'assignment', true, false)
    engine.join({ pin: game.pin, code: 'CODE-1' })
    engine.action(game.id, 'teacher', 'start')
    const recovered = new GameEngine(db, () => clock.now, 100)
    clock.now += 300
    recovered.advance()
    expect(recovered.game(game.id)?.started).toBe(1100)
    expect(recovered.game(game.id)?.deadline).toBe(21100)
    recovered.action(game.id, 'teacher', 'skip')
    recovered.action(game.id, 'teacher', 'finish')
    expect(leaderboard(db, 'first')).toEqual([])
    expect(report(db, 'teacher', game.id).questions[0].skipped).toBe(true)
  })
})

it('rolls back both an inner write and its enclosing batch when seeding fails', () => {
  const { db } = fixture()
  expect(() =>
    db.transaction(() => {
      db.run('UPDATE courses SET title=? WHERE id=?', 'Temporary', 'course')
      db.transaction(() => db.run('UPDATE groups SET name=? WHERE id=?', 'Temporary', 'first'))
      throw new Error('batch failed')
    }),
  ).toThrow('batch failed')
  expect(db.one<{ name: string }>('SELECT name FROM groups WHERE id=?', 'first')?.name).toBe('First')
  expect(db.one<{ title: string }>('SELECT title FROM courses WHERE id=?', 'course')?.title).toBe(
    'Course',
  )
})
