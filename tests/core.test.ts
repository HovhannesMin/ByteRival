import { questionForRanking, rankSession } from '../server/ranking'
import { accuracyRatio } from '../shared/ranking'
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { schemaName } from '../server/postgres-sql'
import { calculateStreak, compareRank, quizIssue, scoreAnswer, type Question, type Ranking } from '../shared/model'
import { leaderboard, report } from '../server/academy'
import { csv, validOrigin } from '../server/http'
import { hash, openDatabase, passwordHash, verifyPassword, type DB } from '../server/db'
import { integrityRecorder, integrityReport, reviewIntegrity } from '../server/integrity'
import { integrityDelivery, pruneIntegrity } from '../server/integrity-delivery'
import { publicQuestion } from '../server/answer-order'
import type { IntegrityObservation } from '../shared/integrity'
import { finalizeDraft, updateDraft } from '../server/answer-drafts'
import { GameEngine } from '../server/game'
import sharp from 'sharp'
import { animatedFixture } from '../scripts/media-fixture'
import { decodeMedia, importMedia, storeMedia } from '../server/media-import'
import { characterImage, characterIsSelectable, selectableCharacters } from '../shared/characters'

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
const pgMode = process.env.QA_TEST_POSTGRES === '1'
let fixtureSchema: string | undefined
const initialSchema = process.env.PG_SCHEMA
const initialBackend = process.env.DATABASE_BACKEND
async function fixtureDatabase(file: string) {
  if (!pgMode) return openDatabase(file)
  if (!process.env.DATABASE_URL_UNPOOLED && !process.env.DATABASE_URL) throw new Error('Set the direct PostgreSQL test URL.')
  if (!fixtureSchema) fixtureSchema = schemaName(`qa_test_${randomUUID().replaceAll('-', '')}`)
  process.env.PG_SCHEMA = fixtureSchema
  process.env.DATABASE_BACKEND = 'postgres'
  return openDatabase()
}
afterEach(async () => {
  await db?.close()
  db = undefined
  if (fixtureSchema) {
    const { default: pg } = await import('pg')
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL })
    try { await client.connect(); await client.query(`DROP SCHEMA IF EXISTS "${fixtureSchema}" CASCADE`) }
    finally { await client.end(); fixtureSchema = undefined }
  }
  if (initialSchema === undefined) delete process.env.PG_SCHEMA
  else process.env.PG_SCHEMA = initialSchema
  if (initialBackend === undefined) delete process.env.DATABASE_BACKEND
  else process.env.DATABASE_BACKEND = initialBackend
  if (fixtureDirectory) {
    rmSync(fixtureDirectory, { recursive: true, force: true })
    fixtureDirectory = undefined
  }
})
async function fixture(file = ':memory:') {
  db = await fixtureDatabase(file)
  for (const [owner, course] of [
    ['teacher', 'course'],
    ['other-teacher', 'other-course'],
  ]) {
    await db.run(
      'INSERT INTO lecturers(id,email,name,password) VALUES (?,?,?,?)',
      owner,
      `${owner}@local.test`,
      owner,
      'test',
    )
    await db.run(
      'INSERT INTO courses(id,owner,title,color,artwork) VALUES (?,?,?,?,?)',
      course,
      owner,
      'Course',
      '#6d48ec',
      'code',
    )
  }
  await db.run(
    'INSERT INTO groups(id,course_id,name,color) VALUES (?,?,?,?)',
    'first',
    'course',
    'First',
    '#6d48ec',
  )
  await db.run(
    'INSERT INTO groups(id,course_id,name,color) VALUES (?,?,?,?)',
    'second',
    'course',
    'Second',
    '#6d48ec',
  )
  for (let i = 1; i <= 5; i++) {
    await db.run(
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
      await db.run('INSERT INTO memberships VALUES (?,?,?,0)', group, `student-${i}`, 1000)
  }
  await db.run(
    `INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated) VALUES ('quiz','teacher','course','Original title','',NULL,?,'published',?)`,
    JSON.stringify([question]),
    1000,
  )
  for (const [assignment, group] of [
    ['assignment', 'first'],
    ['separate', 'first'],
    ['outside', 'second'],
  ]) {
    await db.run('INSERT INTO assignments VALUES (?,?,?,?,?)', assignment, group, 'quiz', assignment, 1000)
  }
  const clock = { now: 1000 }
  const engine = new GameEngine(db, () => clock.now, 100, false)
  return { db, engine, clock }
}
async function complete(engine: GameEngine, game: string) {
  await engine.action(game, 'teacher', 'reveal')
  await engine.action(game, 'teacher', 'next')
  await engine.action(game, 'teacher', 'next')
}

describe('V1.2 multimedia and characters', () => {
  it('preserves animated frames, normalizes stills and deduplicates only within the owning workspace', async () => {
    const { db } = await fixture()
    const animated = await decodeMedia(animatedFixture)
    const metadata = await sharp(animated.data, { animated: true }).metadata()
    expect(animated).toMatchObject({ mime: 'image/gif', width: 1, height: 1 })
    expect(metadata.pages).toBe(2)
    expect(metadata.delay).toEqual([100, 100])
    const jpeg = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#71ffea' } }).jpeg().toBuffer()
    expect(await decodeMedia(jpeg)).toMatchObject({ mime: 'image/webp', width: 1600, height: 800 })
    await expect(decodeMedia(Buffer.from('GIF89a'))).rejects.toThrow(/damaged/)
    await expect(decodeMedia(Buffer.from('not an image'))).rejects.toThrow(/Choose a PNG/)
    await expect(importMedia('http://example.invalid/image.gif')).rejects.toThrow(/public HTTPS/)
    await expect(importMedia('https://localhost/image.gif')).rejects.toThrow(/public HTTPS/)
    const first = await storeMedia(db, 'teacher', animatedFixture)
    expect(await storeMedia(db, 'teacher', animatedFixture)).toEqual(first)
    expect(await storeMedia(db, 'other-teacher', animatedFixture)).not.toEqual(first)
    expect(await db.all('SELECT digest FROM uploads')).toHaveLength(2)
  })

  it('persists a chosen character and renders legacy or invalid identifiers with a safe fallback', async () => {
    const { engine } = await fixture()
    expect(new Set(selectableCharacters).size).toBe(44)
    expect(characterIsSelectable(12)).toBe(false)
    expect(characterImage(12)).toBe(characterImage(30))
    expect(characterImage(-1)).toBe(characterImage(0))
    const room = await engine.create('teacher', 'assignment', true, false)
    await expect(engine.join({ pin: room.pin, nickname: 'Invalid', avatar: 99 })).rejects.toThrow()
    const guest = await engine.join({ pin: room.pin, nickname: 'Animated Guest', avatar: 36 })
    expect(await engine.player(room.id, guest.raw)).toMatchObject({ avatar: 36 })
    const rejoined = await engine.join({ pin: room.pin, nickname: 'Animated Guest', avatar: 0 }, () => guest.raw)
    expect(await engine.player(room.id, rejoined.raw)).toMatchObject({ avatar: 36 })
  })

  it('keeps Fun Poll votes out of scoring, streaks, awards and cumulative rankings', async () => {
    const { db, engine, clock } = await fixture()
    const poll: Question = { ...question, id: 'poll', type: 'poll', answers: question.answers.map((answer) => ({ ...answer, correct: false })) }
    const scored = { ...question, mode: 'accuracy' } as const
    for (const quiz of [[scored, poll, { ...scored, id: 'last' }], [poll]]) {
      expect(quizIssue({ questions: quiz })).toBeUndefined()
      await db.run('UPDATE quizzes SET questions=? WHERE id=?', JSON.stringify(quiz), 'quiz')
      const room = await engine.create('teacher', 'assignment', true, false)
      const guest = await engine.join({ pin: room.pin, code: 'CODE-1' })
      await engine.action(room.id, 'teacher', 'start')
      for (const q of quiz) {
        clock.now += 101
        await engine.advance()
        await engine.answer(room.id, guest.raw, q.id, [q.type === 'poll' ? 'two' : 'one'])
        await engine.action(room.id, 'teacher', 'reveal')
        if (q.type === 'poll') {
          const state = await engine.state((await engine.game(room.id))!, { role: 'host', id: 'teacher' }, new Set())
          expect(state.reveal).toMatchObject({ correct: [], counts: { two: 1 } })
        }
        await engine.action(room.id, 'teacher', 'next')
        if (q.type !== 'poll') await engine.action(room.id, 'teacher', 'next')
      }
      const results = await db.all('SELECT score,correct,answered,questions FROM results WHERE game_id=?', room.id)
      expect(results).toEqual(quiz.length === 1 ? [] : [{ score: 2000, correct: 2, answered: 2, questions: 2 }])
      const saved = await db.one<{ snapshot: string }>('SELECT snapshot FROM session_achievements WHERE game_id=?', room.id)
      if (quiz.length > 1) expect(JSON.parse(saved!.snapshot)).toMatchObject({ eligible: 2, longestStreak: 2 })
      expect((await leaderboard(db, 'first')).find((row) => row.id === 'student-1')).toMatchObject({ score: 2000, played: 1 })
    }
  })
})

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
  it('deduplicates observed focus changes and scopes integrity reports and private reviews by owner', async () => {
    const { db, engine, clock } = await fixture()
    const record = integrityRecorder(db)
    const game = await engine.create('teacher', 'assignment', true, false, 'space', 'strict')
    const player = await engine.join({ pin: game.pin, code: 'CODE-1' })
    const person = (await engine.participants(game.id))[0]
    await record(game.id, player.raw, 'connected')
    await engine.action(game.id, 'teacher', 'start')
    clock.now += 100
    await engine.advance()
    await Promise.all([
      record(game.id, player.raw, 'hidden'), record(game.id, player.raw, 'blur'),
      record(game.id, 'wrong-token', 'hidden'),
    ])
    await record(game.id, player.raw, 'visible')
    await reviewIntegrity(db, game.id, 'teacher', person.id, 'technical', 'A test interruption')
    const report = await integrityReport(db, game.id, 'teacher', new Set([person.id]))
    expect(report.rows[0]).toMatchObject({ status: 'Returned', exits: 1, connected: true, review: { label: 'technical' } })
    expect(report.rows[0].events.map((event) => event.kind)).toEqual(['connected', 'hidden', 'blur', 'visible'])
    expect((await engine.state((await engine.game(game.id))!, { role: 'student', id: person.id }, new Set())))
      .not.toHaveProperty('events')
    await expect(integrityReport(db, game.id, 'other-teacher', new Set())).rejects.toThrow('Room not found')
    await expect(reviewIntegrity(db, game.id, 'other-teacher', person.id, 'reviewed', '')).rejects.toThrow('Room not found')

    const off = await engine.create('teacher', 'assignment', true, false, 'minimal', 'off')
    const noTelemetry = await engine.join({ pin: off.pin, code: 'CODE-1' })
    await record(off.id, noTelemetry.raw, 'connected')
    expect(await db.all('SELECT id FROM fair_play_events WHERE game_id=?', off.id)).toEqual([])
  })

  it('marks delayed visibility intervals as incomplete and keeps focus and clipboard categories separate', async () => {
    const { db, engine, clock } = await fixture()
    const record = integrityRecorder(db)
    const game = await engine.create('teacher', 'assignment', true, false, 'space', 'monitoring', true)
    const player = await engine.join({ pin: game.pin, code: 'CODE-1' })
    await engine.action(game.id, 'teacher', 'start')
    clock.now += 101
    await engine.advance()
    const event = randomUUID()
    await record(game.id, player.raw, 'hidden', event, 0, true)
    await record(game.id, player.raw, 'hidden', event, 0, true)
    await record(game.id, player.raw, 'blur')
    await record(game.id, player.raw, 'focused')
    await record(game.id, player.raw, 'visible')
    await record(game.id, player.raw, 'copy')
    expect(await record(game.id, player.raw, 'context-menu')).toBe(false)
    const { rows } = await integrityReport(db, game.id, 'teacher', new Set())
    expect(rows[0]).toMatchObject({ exits: 1, awayMs: 0, incomplete: 1, copies: 1, visible: true })
  })

  it('persists acknowledged telemetry by sequence and shows returns, uncertainty and health privately', async () => {
    const { db, clock } = await fixture()
    const engine = new GameEngine(db, () => clock.now, 100)
    const strict = await engine.create('teacher', 'assignment', true, false, 'space', 'strict', true)
    const first = await engine.join({ pin: strict.pin, code: 'CODE-1' })
    const second = await engine.join({ pin: strict.pin, code: 'CODE-2' })
    const [person, other] = await Promise.all([engine.player(strict.id, first.raw), engine.player(strict.id, second.raw)])
    const log = integrityDelivery(db)
    const sequence = (n: number, kind: IntegrityObservation['kind'], extra: Partial<IntegrityObservation> = {}): IntegrityObservation =>
      ({ id: randomUUID(), question: 0, sequence: n, kind, ...extra })
    const stream = randomUUID()
    const absent = randomUUID()
    const base = Date.now()
    await engine.action(strict.id, 'teacher', 'start')
    clock.now += 101
    await engine.advance()
    const hidden = sequence(2, 'hidden')
    const visible = sequence(1, 'visible')
    expect(await log(strict.id, first.raw, stream, [hidden], base)).toEqual(['retry'])
    expect(await log(strict.id, 'invalid', stream, [visible], base)).toEqual(['rejected'])
    expect(await log(strict.id, first.raw, stream, [visible, hidden], base)).toEqual(['recorded','recorded'])
    expect(await log(strict.id, first.raw, stream, [hidden], base + 50)).toEqual(['recorded'])
    expect(await log(strict.id, first.raw, stream, [sequence(3,'blur'), sequence(4,'hidden')], base + 200)).toEqual(['recorded','recorded'])
    expect(await log(strict.id, first.raw, stream, [sequence(5,'visible')], base + 2400)).toEqual(['recorded'])
    expect(await log(strict.id, first.raw, stream, [sequence(6,'copy', { blocked: true }),
      sequence(7,'fullscreen-exit'), sequence(8,'hidden', { delayed: true }), sequence(9,'visible')], base + 3000))
      .toEqual(['recorded','recorded','recorded','recorded'])
    expect(await log(strict.id, first.raw, stream, [sequence(10,'visible',{ question: 3 })], base + 3000)).toEqual(['rejected'])
    expect(await log(strict.id, first.raw, stream, [sequence(12,'coverage-gap')], base + 3200)).toEqual(['recorded'])
    expect(await log(strict.id, first.raw, stream, [sequence(13,'hidden')], base + 4000)).toEqual(['recorded'])
    expect(await log(strict.id, second.raw, absent, [sequence(1,'visible')], base + 4000)).toEqual(['recorded'])
    const online = new Set([person!.id, other!.id])
    const report = await integrityReport(db, strict.id, 'teacher', online, new Map([
      [person!.id,{ at:base + 5000, pending:true, available:true }],
    ]), base + 5000)
    const row = report.rows.find((item) => item.id === person!.id)!
    expect(row).toMatchObject({ exits: 3, returns: 2, awayMs: 2400, maxAwayMs: 2400,
      incomplete: 3, health: 'Events pending', copies: 1, blockedAttempts: 1, fullscreenExits: 1, status: 'Away' })
    expect(row.episodes.map((item) => item.duration)).toEqual([2400, undefined, undefined])
    expect(row.episodes[2].returned).toBeUndefined()
    expect(row.events.filter((item) => item.kind === 'hidden')).toHaveLength(3)
    expect(report.rows.find((item) => item.id === other!.id)).toMatchObject({ exits: 0, health: 'Monitoring unavailable' })
    await expect(integrityReport(db, strict.id, 'other-teacher', online)).rejects.toThrow('Room not found')
    const digest = 'fictional-student-session'
    await db.run('INSERT INTO student_accounts (student_id,email,password,created) VALUES (?,?,?,?)',
      'student-2', 'fictional@example.invalid', 'unused-fixture', base)
    await db.run('INSERT INTO student_sessions VALUES (?,?,?)', digest, 'student-2', base + 600_000)
    await db.run('INSERT INTO participant_account_sessions VALUES (?,?,?)', strict.id, other!.id, digest)
    expect(await log(strict.id, second.raw, absent, [sequence(2,'blur')], base + 6000)).toEqual(['recorded'])
    await db.run("INSERT INTO account_blocks VALUES ('student',?,?)", 'student-2', base + 6000)
    expect(await log(strict.id, second.raw, absent, [sequence(3,'hidden')], base + 7000)).toEqual(['rejected'])
    const recovered = await integrityReport(db, strict.id, 'teacher', new Set())
    expect(recovered.rows.find((item) => item.id === person!.id)?.returns).toBe(2)

    const off = await engine.create('teacher', 'assignment', true, false, 'space', 'off')
    const unmonitored = await engine.join({ pin: off.pin, code: 'CODE-1' })
    expect(await log(off.id, unmonitored.raw, randomUUID(), [sequence(1,'visible')])).toEqual(['rejected'])
    expect(await db.all('SELECT id FROM fair_play_events WHERE game_id=?', off.id)).toHaveLength(0)
  })

  it('retains historical integrity while expiring data for a completed newer room', async () => {
    const { db, clock, engine: legacy } = await fixture()
    const upgraded = new GameEngine(db, () => clock.now, 100)
    for (const engine of [legacy, upgraded]) {
      const room = await engine.create('teacher', 'assignment', true, false, 'space', 'strict')
      const player = await engine.join({ pin: room.pin, code: 'CODE-1' })
      await integrityRecorder(db)(room.id,player.raw,'connected')
      await engine.action(room.id,'teacher','cancel')
    }
    await pruneIntegrity(db, clock.now + 400 * 86_400_000)
    expect(await db.all('SELECT kind FROM fair_play_events')).toEqual([{ kind:'connected' }])
  })

  it('includes only presentation fields in participant question payloads', () => {
    const typed = { ...question, type: 'typed', answers: [], explanation: 'private', futureQuestion: 'never send',
      interaction: { kind: 'typed', accepted: ['private-grade'], caseSensitive: true, collapseSpaces: false } } as const
    const payload = JSON.stringify(publicQuestion({ ...typed, answers:[], interaction:{ ...typed.interaction, accepted:['private-grade'] } }))
    expect(payload).not.toMatch(/private|accepted|caseSensitive|futureQuestion/)
    expect(JSON.parse(payload).interaction).toEqual({ kind: 'typed' })
    expect(JSON.stringify(publicQuestion(question))).not.toContain('"correct"')
  })

  it('uses answer ingress time through a blocked lane and accepts one concurrent submission per player', async () => {
    const { db, engine, clock } = await fixture()
    const game = await engine.create('teacher', 'assignment', true, false)
    const [first, second, third] = await Promise.all(['CODE-1', 'CODE-2', 'CODE-3'].map((code) =>
      engine.join({ pin: game.pin, code }),
    ))
    await engine.action(game.id, 'teacher', 'start')
    clock.now += 100
    await engine.advance()
    const started = clock.now
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const blocked = db.enqueue(() => gate)

    clock.now = started + 500
    const early = engine.answer(game.id, first.raw, question.id, ['one'])
    const duplicate = engine.answer(game.id, first.raw, question.id, ['one'])
    clock.now = started + 1000
    const next = engine.answer(game.id, second.raw, question.id, ['one'])
    clock.now = started + question.seconds * 1000
    const late = engine.answer(game.id, third.raw, question.id, ['one'])
    const outcomes = Promise.allSettled([early, duplicate, next, late])
    release()
    await blocked

    const [accepted, repeated, another, expired] = await outcomes
    expect(accepted.status).toBe('fulfilled')
    expect(repeated).toMatchObject({ status: 'rejected', reason: { status: 409, message: expect.stringMatching(/locked/) } })
    expect(another.status).toBe('fulfilled')
    expect(expired).toMatchObject({ status: 'rejected', reason: { status: 409, message: expect.stringMatching(/closed/) } })
    expect(await db.all('SELECT elapsed,points FROM answers WHERE game_id=? ORDER BY elapsed', game.id))
      .toEqual([500, 1000].map((elapsed) => ({ elapsed, points: scoreAnswer(question, ['one'], elapsed).points })))
  })

  it('verifies memberships, unique PINs, guest rules and participant identity', async () => {
    const { engine } = (await fixture())
    const a = (await engine.create('teacher', 'assignment', true, false))
    const b = (await engine.create('teacher', 'outside', true, false))
    expect(a.pin).toMatch(/^\d{6}$/)
    expect(a.pin).not.toBe(b.pin)
    await expect(engine.join({ pin: a.pin, code: 'CODE-5' })).rejects.toThrow('invalid')
    await expect(engine.join({ pin: b.pin, code: 'CODE-2' })).rejects.toThrow('invalid')
    await expect(engine.join({ pin: a.pin, guest: 'Guest' })).rejects.toThrow('invalid')
    await expect(engine.create('other-teacher', 'assignment', true, false)).rejects.toThrow()
    const p = (await engine.join({ pin: a.pin, code: 'CODE-1' }))
    const p2 = (await engine.join({ pin: a.pin, code: 'CODE-1' }, () => p.raw))
    expect(p2.raw).toBe(p.raw)
    const p3 = (await engine.join({ pin: a.pin, code: 'CODE-1' }))
    expect((await engine.player(a.id, p.raw))).toBeUndefined()
    expect((await engine.player(a.id, p3.raw))?.student_id).toBe('student-1')
    expect((await engine.participants(a.id))).toHaveLength(1)
    expect((await engine.player(b.id, p3.raw))).toBeUndefined()
    await expect(engine.action(a.id, 'other-teacher', 'start')).rejects.toThrow('not found')
    await engine.action(a.id, 'teacher', 'lock')
    await expect(engine.join({ pin: a.pin, code: 'CODE-2' })).rejects.toThrow('no longer accepting')
    await engine.action(a.id, 'teacher', 'remove', (await engine.participants(a.id))[0].id)
    await expect(engine.join({ pin: a.pin, code: 'CODE-1' })).rejects.toThrow('removed')
    const guest = (await engine.create('teacher', 'assignment', false, true))
    expect((await engine.join({ pin: guest.pin, guest: 'Guest' })).gameId).toBe(guest.id)
  })
  it('protects answers, rejects duplicate and late submissions, closes and ranks', async () => {
    const { engine, clock } = (await fixture())
    const game = (await engine.create('teacher', 'assignment', true, false))
    const p = (await engine.join({ pin: game.pin, code: 'CODE-1' }))
    const p2 = (await engine.join({ pin: game.pin, code: 'CODE-2' }))
    await engine.join({ pin: game.pin, code: 'CODE-3' })
    await engine.action(game.id, 'teacher', 'start')
    expect(
      (await engine.state((await engine.game(game.id))!, { role: 'host', id: 'teacher' }, new Set())).question,
    ).toBeUndefined()
    clock.now += 100
    await engine.advance()
    const first = (await engine.state((await engine.game(game.id))!, { role: 'host', id: 'teacher' }, new Set()))
    expect(first.question?.answers).toHaveLength(3)
    expect(first.reveal).toBeUndefined()
    expect(first.question?.answers[0]).not.toHaveProperty('correct')
    expect(first.question).not.toHaveProperty('explanation')
    await expect(engine.answer(game.id, 'unauthorized', 'question-1', ['one'])).rejects.toThrow('unavailable')
    await expect(engine.answer(game.id, p.raw, 'stale', ['one'])).rejects.toThrow('changed')
    clock.now += 5000
    await engine.answer(game.id, p.raw, 'question-1', ['one'])
    await expect(engine.answer(game.id, p.raw, 'question-1', ['one'])).rejects.toThrow('already locked')
    clock.now += 5000
    await engine.answer(game.id, p2.raw, 'question-1', ['one'])
    const me = (await engine.state(
      (await engine.game(game.id))!,
      { role: 'student', id: (await engine.player(game.id, p.raw))!.id },
      new Set(),
    )).me
    expect(me?.selected).toEqual(['one'])
    expect(me?.correct).toBeUndefined()
    expect(me?.score).toBe(0)
    clock.now += 10000
    await expect(engine.answer(game.id, p2.raw, 'question-1', ['one'])).rejects.toThrow('closed')
    await engine.advance()
    expect((await engine.game(game.id))?.phase).toBe('QUESTION_CLOSED')
    clock.now += 350
    await engine.advance()
    const reveal = (await engine.state((await engine.game(game.id))!, { role: 'host', id: 'teacher' }, new Set())).reveal
    expect(reveal?.correct).toEqual(['one'])
    expect(reveal?.counts.one).toBe(2)
    await engine.action(game.id, 'teacher', 'next')
    let state = (await engine.state((await engine.game(game.id))!, { role: 'host', id: 'teacher' }, new Set()))
    expect(state.rankings?.map((r) => r.score)).toEqual([875, 750, 0])
    expect(state.rankings?.[0]).not.toHaveProperty('student')
    await engine.action(game.id, 'teacher', 'next')
    state = (await engine.state((await engine.game(game.id))!, { role: 'host', id: 'teacher' }, new Set()))
    expect(state.phase).toBe('FINAL_PODIUM')
    expect(state.rankings?.map((r) => r.rank)).toEqual([1, 2, 3])
    clock.now += 7000
    await engine.advance()
    expect((await engine.game(game.id))?.phase).toBe('COMPLETED')
  })
  it('preserves frozen content, excludes practice and replays, and isolates group scores', async () => {
    fixtureDirectory = mkdtempSync(join(tmpdir(), 'qa-unit-'))
    const file = join(fixtureDirectory, 'fixture.sqlite')
    const { db: connection, engine, clock } = (await fixture(file))
    const initial = (await engine.create('teacher', 'assignment', true, false))
    await connection.run(
      'UPDATE quizzes SET title=?,questions=? WHERE id=?',
      'Later title',
      JSON.stringify([{ ...question, text: 'Later prompt' }]),
      'quiz',
    )
    async function play(assignment: string, ranked = true, existing?: { id: string; pin: string }) {
      clock.now += 1000
      const game = existing ?? (await engine.create('teacher', assignment, ranked, false))
      const p = (await engine.join({ pin: game.pin, code: 'CODE-1' }))
      await engine.join({ pin: game.pin, code: assignment === 'outside' ? 'CODE-5' : 'CODE-2' })
      await engine.action(game.id, 'teacher', 'start')
      clock.now += 100
      await engine.advance()
      clock.now += 5000
      await engine.answer(game.id, p.raw, 'question-1', ['one'])
      await complete(engine, game.id)
      return game
    }
    await play('assignment', true, initial)
    expect((await report(connection, 'teacher', initial.id)).questions[0].text).toBe(question.text)
    expect((await report(connection, 'teacher', initial.id)).session.title).toBe('Original title')
    await expect(report(connection, 'other-teacher', initial.id)).rejects.toThrow()
    const replay = (await play('assignment'))
    await play('separate', false)
    expect((await leaderboard(connection, 'first'))[0].score).toBe(875)
    expect((await leaderboard(connection, 'second'))).toEqual([])
    await play('outside')
    expect((await leaderboard(connection, 'second'))[0].score).toBe(875)
    expect((await leaderboard(connection, 'first'))[0].score).toBe(875)
    const additional = (await play('separate'))
    expect((await leaderboard(connection, 'first'))[0].score).toBe(1750)
    await engine.action(additional.id, 'teacher', 'finish')
    expect(
      (await connection.one<{ count: number }>(
        'SELECT count(*) AS count FROM results WHERE game_id=?',
        additional.id,
      ))?.count,
    ).toBe(2)
    await connection.run('UPDATE games SET invalidated=1 WHERE id=?', initial.id)
    expect((await leaderboard(connection, 'first'))[0].score).toBe(1750)
    expect((await report(connection, 'teacher', replay.id)).session.title).toBe('Later title')
    expect((await leaderboard(connection, 'first', clock.now + 1))).toEqual([])
    await connection.close()
    db = await fixtureDatabase(file)
    expect((await leaderboard(db, 'first'))[0].score).toBe(1750)
    expect((await report(db, 'teacher', initial.id)).questions[0].text).toBe(question.text)
  })
  it('recovers a persisted intro deadline and excludes a zero-round early finish', async () => {
    const { db, engine, clock } = (await fixture())
    const game = (await engine.create('teacher', 'assignment', true, false))
    await engine.join({ pin: game.pin, code: 'CODE-1' })
    await engine.action(game.id, 'teacher', 'start')
    const recovered = new GameEngine(db, () => clock.now, 100)
    clock.now += 300
    await recovered.advance()
    expect((await recovered.game(game.id))?.started).toBe(1100)
    expect((await recovered.game(game.id))?.deadline).toBe(21100)
    await recovered.action(game.id, 'teacher', 'skip')
    await recovered.action(game.id, 'teacher', 'finish')
    expect((await leaderboard(db, 'first'))).toEqual([])
    expect((await report(db, 'teacher', game.id)).questions[0].skipped).toBe(true)
  })
})

it('rolls back both an inner write and its enclosing batch when seeding fails', async () => {
  const { db } = (await fixture())
  await expect(db.transaction(async () => {
      await db.run('UPDATE courses SET title=? WHERE id=?', 'Temporary', 'course')
      await db.transaction(async () => (await db.run('UPDATE groups SET name=? WHERE id=?', 'Temporary', 'first')))
      throw new Error('batch failed')
    }),
  ).rejects.toThrow('batch failed')
  expect((await db.one<{ name: string }>('SELECT name FROM groups WHERE id=?', 'first'))?.name).toBe('First')
  expect((await db.one<{ title: string }>('SELECT title FROM courses WHERE id=?', 'course'))?.title).toBe(
    'Course',
  )
})

describe('V1.3 interactive questions', () => {
  const puzzle: Question = { ...question, id: 'puzzle', type: 'puzzle', answers: [], mode: 'accuracy',
    interaction: { kind: 'puzzle', items: [{ id: 'aa', text: 'x++;' }, { id: 'bb', text: 'x++;' }, { id: 'cc', text: 'return x;' }],
      sequences: [['aa', 'bb', 'cc'], ['bb', 'aa', 'cc']] } }
  const typed: Question = { ...question, id: 'typed', type: 'typed', answers: [], mode: 'accuracy',
    interaction: { kind: 'typed', accepted: ['1101', 'é', 'Հայերեն', ' &x'], caseSensitive: true, collapseSpaces: false } }
  const match: Question = { ...question, id: 'match', type: 'match', answers: [],
    interaction: { kind: 'match', left: [{ id: 'l1', text: 'int' }, { id: 'l2', text: 'char' }],
      right: [{ id: 'r1', text: 'integer' }, { id: 'r2', text: 'character' }], pairs: [['l1', 'r1'], ['l2', 'r2']] } }
  it('validates puzzle permutations, preserves typing semantics and rejects invalid matching submissions', () => {
    expect(scoreAnswer(puzzle, ['bb', 'aa', 'cc'], 0)).toEqual({ points: 1000, correct: true })
    expect(scoreAnswer(puzzle, ['cc', 'bb', 'aa'], 0).correct).toBe(false)
    expect(() => scoreAnswer(puzzle, ['aa', 'aa', 'cc'], 0)).toThrow()
    for (const variant of [' 1101 ', 'e\u0301', 'Հայերեն', '&x']) expect(scoreAnswer(typed, [variant], 0).correct).toBe(true)
    for (const variant of ['001101', 'É', 'հայերեն', 'x', '& x']) expect(scoreAnswer(typed, [variant], 0).correct).toBe(false)
    expect(() => scoreAnswer(typed, ['x'.repeat(501)], 0)).toThrow()
    expect(scoreAnswer(match, ['l2:r2', 'l1:r1'], 0).correct).toBe(true)
    expect(scoreAnswer(match, ['l1:r2', 'l2:r1'], 0).points).toBe(0)
    expect(() => scoreAnswer(match, ['l1:r1', 'l2:r1'], 0)).toThrow()
    expect(() => scoreAnswer(match, ['l1:r1'], 0)).toThrow()
  })
  it('keeps structured solutions private and retries the exact committed answer after question lock', async () => {
    const { db, engine, clock } = await fixture()
    await db.run('UPDATE quizzes SET questions=? WHERE id=?', JSON.stringify([typed, puzzle, match]), 'quiz')
    const game = await engine.create('teacher', 'assignment', true, false)
    const player = await engine.join({ pin: game.pin, code: 'CODE-1' })
    const person = (await engine.participants(game.id))[0]
    await engine.action(game.id, 'teacher', 'start')
    clock.now += 101
    await engine.advance()
    const state = () => engine.game(game.id).then((g) => engine.state(g!, { role: 'student', id: person.id }, new Set()))
    expect((await state()).question?.interaction).toEqual({ kind: 'typed' })
    expect((await state()).reveal).toBeUndefined()
    await engine.answer(game.id, player.raw, 'typed', ['1101'])
    await expect(engine.answer(game.id, player.raw, 'typed', ['1101'], true)).resolves.toBeUndefined()
    await expect(engine.answer(game.id, player.raw, 'typed', ['001101'], true)).rejects.toThrow()
    expect((await state()).me?.selected).toEqual(['1101'])
    await engine.action(game.id, 'teacher', 'reveal')
    expect((await state()).reveal?.interaction).toEqual(typed.interaction)
    expect(await db.all('SELECT selected FROM answers WHERE game_id=?', game.id)).toHaveLength(1)
  })
  it('scopes bank copies, keeps snapshots independent and computes weighted historical counts', async () => {
    const { db, engine, clock } = await fixture()
    const { bankList, writeBank, applyBank } = await import('../server/question-bank')
    const { questionAnalytics } = await import('../server/question-analytics')
    const entry = await writeBank(db, 'teacher', { question: { ...typed, topic: 'Binary', tags: ['binary', 'c'], difficulty: 'easy' }, course_id: 'course' })
    expect((await bankList(db, 'teacher', { archived: '0', sort: 'updated', page: 1, tag: 'C', topic: 'Binary' })).rows).toHaveLength(1)
    expect((await bankList(db, 'other-teacher', { archived: '0', sort: 'updated', page: 1 })).rows).toEqual([])
    await expect(applyBank(db, 'other-teacher', [entry.id], { course: 'other-course', title: 'Unauthorized' })).rejects.toThrow()
    const copy = await applyBank(db, 'teacher', [entry.id], { course: 'course', title: 'Independent copy' })
    await expect(applyBank(db, 'teacher', [entry.id], { quiz: copy.id })).rejects.toThrow(/already contains/)
    await writeBank(db, 'teacher', { question: { ...entry.question, text: 'Revised prompt' }, revision: 1 }, entry.id)
    const draft = await db.one<{ questions: string }>('SELECT questions FROM quizzes WHERE id=?', copy.id)
    const [copied]: Question[] = JSON.parse(draft!.questions)
    expect(copied.source).toEqual({ id: entry.id, revision: 1 })
    expect(copied.text).toBe(typed.text)
    await db.run('UPDATE quizzes SET questions=? WHERE id=?', draft!.questions, 'quiz')
    const game = await engine.create('teacher', 'assignment', true, false)
    await db.run('UPDATE games SET retain_answers=1 WHERE id=?', game.id)
    const first = await engine.join({ pin: game.pin, code: 'CODE-1' })
    await engine.join({ pin: game.pin, code: 'CODE-2' })
    await engine.join({ pin: game.pin, code: 'CODE-3' })
    await engine.action(game.id, 'teacher', 'start')
    clock.now += 101
    await engine.advance()
    await engine.answer(game.id, first.raw, copied.id, ['1101'])
    await complete(engine, game.id)
    const analytics = await questionAnalytics(db, 'teacher', { topic: 'Binary' })
    expect(analytics.total).toMatchObject({ eligible: 3, submitted: 1, correct: 1, incorrect: 0, unanswered: 2, ranked: 1 })
    expect(analytics.topics).toMatchObject([{ topic: 'Binary', correct: 1, eligible: 3, questions: 1 }])
    expect((await questionAnalytics(db, 'other-teacher', {})).rows).toEqual([])
  })
})

describe('configurable classroom rankings', () => {
  it('orders accuracy by correct count, points, correct response time and competition ties', () => {
    const player = (id: string, correct: number, score: number, correctTime: number): Ranking => ({
      id, name: id, avatar: 0, correct, score, correctTime, rank: 0,
      answered: correct, questions: 20, streak: 0, movement: 0, latest: 0,
    })
    const rows = [
      player('fewer', 17, 15449, 700),
      player('more', 19, 15271, 3200),
      player('faster', 19, 15271, 3000),
      player('tied', 19, 15271, 3000),
      player('more-points', 19, 15272, 6000),
    ]
    const fields = (mode: 'speed' | 'accuracy') => rankSession(rows, mode).map(({ id, rank, score }) => [id, rank, score])
    expect(fields('accuracy')).toEqual([
      ['more-points', 1, 15272], ['faster', 2, 15271], ['tied', 2, 15271], ['more', 4, 15271], ['fewer', 5, 15449],
    ])
    expect(fields('speed')[0]).toEqual(['fewer', 1, 15449])
    expect(fields('speed').map((row) => row[1])).toEqual([1, 2, 3, 4, 5])
    expect(accuracyRatio(0, 0)).toBe(0)
  })

  it('awards a fixed score per correct answer in Accuracy First and preserves the configured Speed Based formula', () => {
    const weighted = { ...question, points: 4000 }
    expect(scoreAnswer(questionForRanking(weighted, 'accuracy'), ['one'], 0)).toEqual({ correct: true, points: 1000 })
    expect(scoreAnswer(questionForRanking(weighted, 'accuracy'), ['one'], 19000)).toEqual({ correct: true, points: 1000 })
    expect(scoreAnswer(questionForRanking(weighted, 'accuracy'), ['two'], 0)).toEqual({ correct: false, points: 0 })
    expect(scoreAnswer(questionForRanking(weighted, 'speed'), ['one'], 19000)).toEqual({ correct: true, points: 2100 })
  })

  it('freezes scoring and ranking, saves shared ranks, and aggregates eligible answers only', async () => {
    const { db, engine, clock } = await fixture()
    const high: Question = { ...question, points: 2000, mode: 'accuracy' }
    const multiple: Question = { ...question, id: 'multiple', type: 'multiple', points: 400, mode: 'accuracy',
      answers: question.answers.map((a, index) => ({ ...a, correct: index < 2 })) }
    const typed: Question = { ...question, id: 'typed', type: 'typed', points: 400, mode: 'accuracy', answers: [],
      interaction: { kind: 'typed', accepted: ['answer'], caseSensitive: false, collapseSpaces: true } }
    const poll: Question = { ...question, id: 'poll', type: 'poll', answers: question.answers.map((answer) => ({ ...answer, correct: false })) }
    const skipped: Question = { ...question, id: 'skipped' }
    await db.run('UPDATE quizzes SET questions=?,ranking_mode=? WHERE id=?', JSON.stringify([high, multiple, poll, typed, skipped]), 'accuracy', 'quiz')
    const accuracy = await engine.create('teacher', 'assignment', true, false)
    await db.run("UPDATE quizzes SET ranking_mode='speed' WHERE id='quiz'")
    const speed = await engine.create('teacher', 'assignment', true, false)
    await expect(engine.create('other-teacher', 'assignment', true, false, undefined, undefined, false,
      { rankingMode: 'accuracy' })).rejects.toMatchObject({ status: 404 })
    await expect(engine.create('teacher', 'assignment', true, false, undefined, undefined, false,
      { mode: 'neural', rankingMode: 'accuracy' })).rejects.toMatchObject({ status: 422 })
    const snapshots = []
    for (const [room, mode] of [[accuracy, 'accuracy'], [speed, 'speed']] as const) {
      const players = await Promise.all([1, 2, 3, 4].map((n) => engine.join({ pin: room.pin, code: 'CODE' + n })))
      await engine.action(room.id, 'teacher', 'start')
      for (const q of [high, multiple, poll, typed, skipped]) {
        clock.now += 101
        await engine.advance()
        if (q.id === skipped.id) await engine.action(room.id, 'teacher', 'skip')
        else {
          const answers = q.id === high.id ? [{ index: 0, chosen: ['one'] }, { index: 1, chosen: ['two'] }]
            : q.type === 'poll' ? [{ index: 3, chosen: ['one'] }]
            : [1, 2].map((index) => ({ index, chosen: q.type === 'typed' ? ['ANSWER'] : ['one', 'two'] }))
          await Promise.all(answers.map(({ index, chosen }) => engine.answer(room.id, players[index].raw, q.id, chosen)))
          if (q.id === typed.id) {
            clock.now = (await engine.game(room.id))!.deadline!
            await expect(engine.answer(room.id, players[3].raw, q.id, ['answer'])).rejects.toMatchObject({ status: 409 })
            await engine.advance()
          }
          await engine.action(room.id, 'teacher', 'reveal')
        }
        await engine.action(room.id, 'teacher', 'next')
        if (q.type !== 'poll') {
          if (q.id === skipped.id) {
            const live = await engine.state((await engine.game(room.id))!, { role: 'host', id: 'teacher' }, new Set())
            expect(live.rankingMode).toBe(mode)
            expect(live.rankings?.map(({ correct, questions }) => [correct, questions]))
              .toEqual(mode === 'accuracy' ? [[2, 3], [2, 3], [1, 3], [0, 3]] : [[1, 3], [2, 3], [2, 3], [0, 3]])
            snapshots.push(live.rankings?.map(({ id, rank }) => [id, rank]))
          }
          await engine.action(room.id, 'teacher', 'next')
        }
      }
      const restarted = new GameEngine(db, () => clock.now)
      const final = await restarted.state((await restarted.game(room.id))!, { role: 'host', id: 'teacher' }, new Set())
      expect(final.rankings?.map(({ id, rank }) => [id, rank])).toEqual(snapshots.at(-1))
      const history = await report(db, 'teacher', room.id)
      expect(history.session.rankingMode).toBe(mode)
      expect(history.rankings.map(({ id, rank }) => [id, rank])).toEqual(snapshots.at(-1))
      expect(history.rankings.map(({ rank }) => rank)).toEqual(mode === 'accuracy' ? [1, 1, 3, 4] : [1, 2, 3, 4])
      expect(history.rankings.find((row) => row.student === 'student-1')).toMatchObject({ score: mode === 'accuracy' ? 1000 : 2000, correct: 1, questions: 3 })
      expect(history.rankings.find((row) => row.student === 'student-4')).toMatchObject({ score: 0, correct: 0, answered: 0, questions: 3 })
      expect(history.rankings.find((row) => row.student === 'student-2')).toMatchObject({ score: mode === 'accuracy' ? 2000 : 800, correct: 2, questions: 3 })
    }
    await db.run("UPDATE quizzes SET questions=? WHERE id='quiz'", JSON.stringify([high]))
    const short = await engine.create('teacher', 'separate', true, false, undefined, undefined, false, { rankingMode: 'accuracy' })
    const first = await engine.join({ pin: short.pin, code: 'CODE1' })
    const second = await engine.join({ pin: short.pin, code: 'CODE2' })
    await engine.action(short.id, 'teacher', 'start')
    clock.now += 101
    await engine.advance()
    await engine.answer(short.id, first.raw, high.id, ['one'])
    await engine.answer(short.id, second.raw, high.id, ['two'])
    await complete(engine, short.id)
    const points = await leaderboard(db, 'first', 0, clock.now + 1)
    expect(points.find((row) => row.id === 'student-1')).toMatchObject({ score: 2000, played: 2 })
    const ratios = await leaderboard(db, 'first', 0, clock.now + 1, 'accuracy')
    const weighted = ratios.find((row) => row.id === 'student-1')!
    expect(weighted).toMatchObject({ correct: 2, questions: 4, played: 2, score: 2000 })
    expect(accuracyRatio(weighted.correct, weighted.questions)).toBe(0.5)
    expect(ratios[0]).toMatchObject({ id: 'student-3', correct: 2, questions: 3 })
  })
})


const partialQuestion: Question = {
  ...question, id: 'partial-round', type: 'multiple',
  answers: ['a','b','c','d'].map((id) => ({ id, text: id, correct: id !== 'd' })),
}
describe('editable answer policy', () => {
  it('penalizes wrong choices, handles all-correct options and rounds the timed fraction once', () => {
    const grade = (selected: string[], elapsed = 0) => scoreAnswer(partialQuestion, selected, elapsed, true)
    for (const [selected, points] of [
      [['a'], 333], [['b','c'], 667], [['a','b','c'], 1000], [['a','b','c','d'], 0],
      [['b','d'], 0], [['d'], 0],
    ] as const) expect(grade([...selected])).toMatchObject({ points, correct: points === 1000 })
    expect(grade(['a','b'], 10_000)).toEqual({ correct: false, points: 500 })
    expect(grade(['a'], 20)).toEqual({ correct: false, points: 333 })
    expect(scoreAnswer({ ...partialQuestion, answers: partialQuestion.answers.slice(0, 3) }, ['a','b'], 0, true).points).toBe(667)
    const scored = { ...partialQuestion, points: 1001 }
    expect(scoreAnswer(scored, ['a'], 40, true).points).toBe(333)
    expect(scoreAnswer(partialQuestion, ['a','b'], 0).points).toBe(0)
    const standings = [{ id: 'full', score: 1000, correct: 1, questions: 2, correctTime: 9000, answered: 1 },
      { id: 'partial', score: 1200, correct: 0, questions: 2, correctTime: 0, answered: 2 }].map((row) => ({ ...row, name: row.id, avatar: 0, rank: 0, streak: 0, latest: 0, movement: 0 }))
    expect(rankSession(standings, 'accuracy')[0].id).toBe('full')
    expect(rankSession(standings, 'speed')[0].id).toBe('partial')
  })

  it('finalizes only the last accepted revisions, survives restart, and preserves legacy results', async () => {
    fixtureDirectory = mkdtempSync(join(tmpdir(), 'byterival-editable-'))
    const file = join(fixtureDirectory, 'official.sqlite')
    const { db: first, clock, engine: legacy } = await fixture(file)
    const prior = await legacy.create('teacher', 'assignment', true, false)
    await first.run('UPDATE games SET retain_answers=1 WHERE id=?', prior.id)
    const legacyPlayer = await legacy.join({ pin: prior.pin, code: 'CODE1' })
    await legacy.action(prior.id, 'teacher', 'start')
    clock.now += 100
    await legacy.advance()
    await legacy.answer(prior.id, legacyPlayer.raw, question.id, ['one'])
    await complete(legacy, prior.id)
    const oldAnswers = await first.all('SELECT * FROM answers WHERE game_id=?', prior.id)
    const oldResults = await first.all('SELECT * FROM results WHERE game_id=?', prior.id)
    const oldAwards = await first.all('SELECT * FROM session_achievements WHERE game_id=?', prior.id)
    await first.run("UPDATE quizzes SET questions=? WHERE id='quiz'", JSON.stringify([partialQuestion, question]))
    let engine = new GameEngine(first, () => clock.now, 100)
    const room = await engine.create('teacher', 'assignment', true, false, undefined, undefined, false, { rankingMode: 'accuracy' })
    const players = await Promise.all([1,2,3].map((i) => engine.join({ pin: room.pin, code: 'CODE' + i })))
    const people = await Promise.all(players.map(async (p) => (await engine.player(room.id, p.raw))!.id))
    const state = async (index: number) => engine.state((await engine.game(room.id))!,
      { id: index === -1 ? 'teacher' : people[index], role: index === -1 ? 'host' : 'student' }, new Set())
    const edit = (i: number, revision: number, selected: string[], round = 0) => engine.answer(
      room.id, players[i].raw, round ? question.id : partialQuestion.id, selected, false, { round, revision })
    await engine.action(room.id, 'teacher', 'start')
    clock.now += 100
    await engine.advance()
    const initial = clock.now
    expect((await edit(0, 1, ['a']))?.receipt).toEqual({ revision: 1, selected: ['a'] })
    expect((await edit(0, 3, ['a','b']))?.receipt).toMatchObject({ stale: true, revision: 1 })
    clock.now += 1000
    await Promise.all([edit(0, 2, ['b','a']), edit(1, 1, ['d']), edit(2, 1, ['a'])])
    expect((await state(-1))).toMatchObject({ phase: 'QUESTION_ACTIVE', saved: 3, submitted: 0 })
    expect((await state(0)).me?.draft).toEqual({ revision: 2, selected: ['a','b'] })
    expect((await state(1)).me).toMatchObject({ draft: { selected: ['d'] }, score: 0 })
    expect((await state(1)).reveal).toBeUndefined()
    expect((await state(1)).saved).toBeUndefined()
    expect(await first.all('SELECT * FROM answers WHERE game_id=?', room.id)).toEqual([])
    clock.now += 300
    expect((await edit(0, 2, ['b','a']))?.receipt.stale).toBeUndefined()
    expect((await edit(0, 1, ['a']))?.receipt.stale).toBe(true)
    await edit(0, 3, ['b','a'])
    await edit(2, 2, [])
    expect(await first.one('SELECT elapsed FROM answer_drafts WHERE participant_id=?', people[0])).toEqual({ elapsed: 1000 })
    await expect(engine.action(room.id, 'other-teacher', 'reveal')).rejects.toMatchObject({ status: 404 })
    await engine.action(room.id, 'teacher', 'pause')
    clock.now += 24_000
    expect((await engine.advance()).has(room.id)).toBe(false)
    await expect(edit(0, 4, ['c'])).rejects.toMatchObject({ status: 409 })
    await first.close()
    const second = await fixtureDatabase(file)
    db = second
    engine = new GameEngine(second, () => clock.now, 100)
    expect((await state(0)).me?.draft).toMatchObject({ revision: 3, selected: ['a','b'] })
    await engine.action(room.id, 'teacher', 'resume')
    const deadline = (await engine.game(room.id))!.deadline!
    expect(deadline).toBe(initial + partialQuestion.seconds * 1000 + 24_000)
    clock.now = deadline
    await expect(edit(0, 4, ['a','b','c'])).rejects.toMatchObject({ status: 409 })
    await engine.advance()
    expect((await state(-1)).submitted).toBe(2)
    expect((await state(0)).me?.partial).toBeUndefined()
    clock.now += 350
    await engine.advance()
    expect((await state(0)).me).toMatchObject({ partial: { selectedCorrect: 2, totalCorrect: 3, points: 667 },
      selected: ['a','b'], correct: false, correctCount: 0, streak: 0, score: 667 })
    expect((await state(2)).me?.selected).toBeUndefined()
    expect(await second.all('SELECT * FROM answer_drafts WHERE game_id=?', room.id)).toEqual([])
    await engine.action(room.id, 'teacher', 'next')
    await engine.action(room.id, 'teacher', 'next')
    clock.now += 100
    await engine.advance()
    await edit(0, 1, ['two'], 1)
    const lastOnTime = edit(0, 2, ['one'], 1)
    const close = engine.action(room.id, 'teacher', 'reveal')
    const tooLate = expect(edit(0, 3, ['two'], 1)).rejects.toMatchObject({ status: 409 })
    await Promise.all([lastOnTime, close, tooLate])
    expect((await state(0)).me).toMatchObject({ selected: ['one'], correct: true, streak: 1 })
    await Promise.all([engine.action(room.id, 'teacher', 'finish'), engine.action(room.id, 'teacher', 'finish')])
    expect(await second.all('SELECT * FROM answers WHERE game_id=?', room.id)).toEqual([])
    expect(await second.all('SELECT * FROM answer_drafts WHERE game_id=?', room.id)).toEqual([])
    expect(await second.all('SELECT * FROM answers WHERE game_id=?', prior.id)).toEqual(oldAnswers)
    const { questionAnalytics } = await import('../server/question-analytics')
    expect((await questionAnalytics(second, 'teacher', { session: room.id })).rows).toEqual([])
    const result = await second.one('SELECT score,correct,answered FROM results WHERE game_id=? AND participant_id=?', room.id, people[0])
    expect(result).toEqual({ score: 1667, correct: 1, answered: 2 })
    clock.now += 24 * 60 * 60_000
    engine = new GameEngine(second, () => clock.now, 100)
    await engine.advance()
    expect((await state(-1)).phase).toBe('COMPLETED')
    expect((await state(0)).me).toMatchObject({ score: 1667, correctCount: 1 })
    expect(await second.all('SELECT * FROM results WHERE game_id=?', prior.id)).toEqual(oldResults)
    expect(await second.all('SELECT * FROM session_achievements WHERE game_id=?', prior.id)).toEqual(oldAwards)
  })

  it('accepts incomplete matches, editable puzzle orders, equivalent typed input and unscored polls', () => {
    const typed: Question = { ...question, type: 'typed', answers: [], interaction: {
      kind: 'typed', accepted: ['correct answer'], caseSensitive: false, collapseSpaces: true,
    } }
    const first = updateDraft(typed, undefined, 1, ['wrong'], 200).row!
    const second = updateDraft(typed, first, 2, ['CORRECT answer'], 500).row!
    const third = updateDraft(typed, second, 3, [' correct  answer '], 1500).row!
    expect(third.elapsed).toBe(500)
    expect(finalizeDraft(typed, third)).toMatchObject({ correct: true })
    expect(finalizeDraft(typed, updateDraft(typed, third, 4, ['   '], 1900).row!)).toBeUndefined()
    const puzzle: Question = { ...question, type: 'puzzle', answers: [], interaction: {
      kind: 'puzzle', items: [{ id: 'first', text: '1' }, { id: 'second', text: '2' }], sequences: [['first','second']],
    } }
    const order = updateDraft(puzzle, undefined, 1, ['second','first'], 500).row!
    expect(finalizeDraft(puzzle, updateDraft(puzzle, order, 2, ['first','second'], 900).row!)).toMatchObject({ correct: true })
    const match: Question = { ...question, type: 'match', answers: [], interaction: {
      kind: 'match', left: [{id:'l1',text:'1'},{id:'l2',text:'2'}], right: [{id:'r1',text:'1'},{id:'r2',text:'2'}],
      pairs: [['l1','r1'],['l2','r2']],
    } }
    const incomplete = updateDraft(match, undefined, 1, ['l1:r2'], 500).row!
    expect(finalizeDraft(match, incomplete)).toMatchObject({ correct: false, points: 0 })
    expect(finalizeDraft(match, updateDraft(match, incomplete, 2, ['l1:r1','l2:r2'], 900).row!)).toMatchObject({ correct: true })
    expect(() => updateDraft(match, incomplete, 2, ['l1:r1','l2:r1'], 900)).toThrow()
    const poll = { ...question, type: 'poll' as const }
    const vote = updateDraft(poll, undefined, 1, ['one'], 500).row!
    expect(finalizeDraft(poll, updateDraft(poll, vote, 2, ['two'], 900).row!)).toMatchObject({ selected: ['two'], correct: false, points: 0 })
    const bool = { ...question, type: 'boolean' as const, answers: question.answers.slice(0, 2) }
    const unset = updateDraft(bool, undefined, 1, ['two'], 600).row!
    expect(finalizeDraft(bool, updateDraft(bool, unset, 2, ['one'], 900).row!)).toMatchObject({ selected: ['one'], correct: true })
  })
})
