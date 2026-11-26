import { randomInt } from 'node:crypto'
import {
  calculateStreak,
  compareRank,
  quizIssue,
  scoreAnswer,
  type GameState,
  type HostAction,
  type Phase,
  type Question,
  type Ranking,
} from '../shared/model'
import { hash, id, Problem, required, token, type DB } from './db'

type Game = {
  id: string
  assignment_id: string
  title: string
  course: string
  group_id: string
  group_name: string
  owner: string
  questions: string
  pin: string
  phase: Phase
  ranked: number
  guests: number
  locked: number
  question_index: number
  started: number | null
  deadline: number | null
  updated: number
}
type Participant = {
  id: string
  student_id: string | null
  display_name: string
  avatar: number
  token_hash: string
  removed: number
}
type Answer = {
  participant_id: string
  question_index: number
  selected: string
  correct: number
  points: number
  elapsed: number
}
type Round = { question_index: number; skipped: number }
type Player = { id: string; role: 'host' | 'student' }

const gameQuery = `SELECT x.*,v.title,v.questions,c.title AS course,c.owner,g.id AS group_id,g.name AS group_name
  FROM games x JOIN quiz_versions v ON v.id=x.version_id JOIN assignments a ON a.id=x.assignment_id
  JOIN groups g ON g.id=a.group_id JOIN courses c ON c.id=g.course_id`
const idleExpiry = 12 * 60 * 60 * 1000

export class GameEngine {
  constructor(
    private db: DB,
    private clock = Date.now,
    private introMs = 3000,
  ) {}
  async game(gameId: string) {
    return (await this.db.one<Game>(`${gameQuery} WHERE x.id=?`, gameId))
  }
  async participants(gameId: string) {
    return (await this.db.all<Participant>(
      'SELECT * FROM participants WHERE game_id=? AND removed=0 ORDER BY joined,id',
      gameId,
    ))
  }
  async player(gameId: string, raw: string) {
    return (await this.db.one<Participant>(
      'SELECT * FROM participants WHERE game_id=? AND token_hash=? AND removed=0',
      gameId,
      hash(raw),
    ))
  }

  async create(owner: string, assignment: string, ranked: boolean, guests: boolean) {
    return (await this.db.transaction(async () => {
      const quiz = required(
        (await this.db.one<{ id: string; title: string; questions: string; status: string }>(
          `SELECT q.id,q.title,q.questions,q.status
        FROM assignments a JOIN quizzes q ON q.id=a.quiz_id JOIN groups g ON g.id=a.group_id
        JOIN courses c ON c.id=g.course_id JOIN courses qc ON qc.id=q.course_id
        WHERE a.id=? AND q.owner=? AND c.owner=? AND g.archived=0 AND c.archived=0 AND qc.archived=0`,
          assignment,
          owner,
          owner,
        )),
      )
      if (quiz.status !== 'published') throw new Problem(409, 'Publish the quiz before hosting.')
      const questions = JSON.parse(quiz.questions) as Question[]
      const issue = quizIssue({ questions })
      if (issue) throw new Problem(422, issue)
      if (ranked && guests) throw new Problem(422, 'Guest access is available in practice rooms.')
      const now = this.clock()
      const version = (await this.db.one<{ id: string }>(
        'SELECT id FROM quiz_versions WHERE quiz_id=? AND title=? AND questions=?',
        quiz.id,
        quiz.title,
        quiz.questions,
      ))
      const versionId = version?.id ?? id()
      if (!version)
        await this.db.run(
          'INSERT INTO quiz_versions VALUES (?,?,?,?,?)',
          versionId,
          quiz.id,
          quiz.title,
          quiz.questions,
          now,
        )
      await this.db.run(
        `UPDATE games SET phase='CANCELLED',deadline=NULL,updated=? WHERE completed IS NULL
        AND phase!='CANCELLED' AND updated<=?`,
        now,
        now - idleExpiry,
      )
      let pin: string | undefined
      for (let attempt = 0; attempt < 40 && !pin; attempt++) {
        const candidate = String(randomInt(0, 1_000_000)).padStart(6, '0')
        if (
          !(await this.db.one(
            `SELECT id FROM games WHERE pin=? AND phase NOT IN ('COMPLETED','CANCELLED','FINAL_PODIUM')`,
            candidate,
          ))
        )
          pin = candidate
      }
      if (!pin) throw new Problem(503, 'No game PINs are available. Try again.')
      const gameId = id()
      await this.db.run(
        `INSERT INTO games(id,assignment_id,version_id,pin,phase,ranked,guests,created,updated) VALUES (?,?,?,?,'LOBBY',?,?,?,?)`,
        gameId,
        assignment,
        versionId,
        pin,
        Number(ranked),
        Number(guests),
        now,
        now,
      )
      return { id: gameId, pin }
    }))
  }

  async join(
    input: { pin: string; code?: string; guest?: string; nickname?: string },
    existingToken?: (room: string) => string | undefined,
  ) {
    return (await this.db.transaction(async () => {
      const game = required(
        (await this.db.one<Game>(
          `${gameQuery} WHERE x.pin=? AND x.phase NOT IN ('COMPLETED','CANCELLED','FINAL_PODIUM')
        AND x.updated>?`,
          input.pin,
          this.clock() - idleExpiry,
        )),
        'This PIN is unavailable or the game has ended.',
      )
      const student = input.code
        ? (await this.db.one<{ id: string; display_name: string; avatar: number }>(
            `SELECT s.id,s.display_name,s.avatar
        FROM students s JOIN memberships m ON m.student_id=s.id JOIN groups g ON g.id=m.group_id JOIN courses c ON c.id=g.course_id
        WHERE m.group_id=? AND s.owner=? AND s.code_hash=? AND s.archived=0 AND m.archived=0 AND g.archived=0 AND c.archived=0`,
            game.group_id,
            game.owner,
            hash(input.code.replace(/[\s-]/g, '').toUpperCase()),
          ))
        : undefined
      const nickname = input.nickname ?? (game.guests ? input.guest : undefined)
      if (input.code && !student) throw new Problem(403, 'This access code is invalid for the room.')
      if (!student && !nickname) {
        if (input.guest) throw new Problem(403, 'This access code is invalid for the room.')
        throw new Problem(422, 'Choose a nickname to join.')
      }
      const priorToken = existingToken?.(game.id)
      const prior = student
        ? (await this.db.one<Participant>(
            'SELECT * FROM participants WHERE game_id=? AND student_id=?',
            game.id,
            student.id,
          ))
        : priorToken
          ? (await this.player(game.id, priorToken))
          : undefined
      if (prior?.removed) throw new Problem(403, 'The lecturer removed this participant.')
      if (priorToken && prior && prior.token_hash === hash(priorToken))
        return { gameId: game.id, raw: priorToken }
      if (!prior && (game.phase !== 'LOBBY' || game.locked))
        throw new Problem(409, 'The room is no longer accepting new players.')
      if (!student && input.nickname && !prior) {
        const normalized = input.nickname.normalize('NFKC').toLowerCase()
        if (
          (await this.participants(game.id)).some(
            (player) => player.display_name.normalize('NFKC').toLowerCase() === normalized,
          )
        )
          throw new Problem(409, 'That nickname is already in use in this room.')
      }
      const raw = token()
      if (prior) await this.db.run('UPDATE participants SET token_hash=? WHERE id=?', hash(raw), prior.id)
      else
        await this.db.run(
          'INSERT INTO participants(id,game_id,student_id,display_name,avatar,token_hash,joined) VALUES (?,?,?,?,?,?,?)',
          id(),
          game.id,
          student?.id ?? null,
          student?.display_name ?? nickname!,
          student?.avatar ?? randomInt(20),
          hash(raw),
          this.clock(),
        )
      return { gameId: game.id, raw }
    }))
  }

  private async phase(
    gameId: string,
    phase: Phase,
    started: number | null = null,
    deadline: number | null = null,
  ) {
    await this.db.run(
      'UPDATE games SET phase=?,updated=?,started=?,deadline=? WHERE id=?',
      phase,
      this.clock(),
      started,
      deadline,
      gameId,
    )
  }

  async advance() {
    const now = this.clock()
    const changed = new Set<string>()
    const games = (await this.db.all<{ id: string }>(
      `SELECT id FROM games WHERE (deadline<=? AND phase IN
      ('QUESTION_INTRO','QUESTION_ACTIVE','QUESTION_CLOSED','FINAL_PODIUM')) OR (completed IS NULL AND updated<=? AND phase!='CANCELLED')`,
      now,
      now - idleExpiry,
    ))
    for (const { id: gameId } of games) {
      await this.db.transaction(async () => {
        const game = (await this.game(gameId))
        if (!game) return
        if (game.updated <= now - idleExpiry) await this.phase(gameId, 'CANCELLED')
        else if (game.deadline !== null && now >= game.deadline) {
          if (game.phase === 'QUESTION_INTRO') {
            const q = (JSON.parse(game.questions) as Question[])[game.question_index]
            const started = game.deadline
            const deadline = started + q.seconds * 1000
            await this.db.run(
              'UPDATE rounds SET started=?,deadline=? WHERE game_id=? AND question_index=?',
              started,
              deadline,
              gameId,
              game.question_index,
            )
            await this.phase(gameId, 'QUESTION_ACTIVE', started, deadline)
            if (now >= deadline) await this.phase(gameId, 'ANSWER_REVEAL')
          } else if (game.phase === 'QUESTION_ACTIVE')
            await this.phase(gameId, 'QUESTION_CLOSED', null, now + 350)
          else if (game.phase === 'QUESTION_CLOSED') await this.phase(gameId, 'ANSWER_REVEAL')
          else if (game.phase === 'FINAL_PODIUM') await this.phase(gameId, 'COMPLETED')
        }
        changed.add(gameId)
      })
    }
    return changed
  }

  async action(gameId: string, owner: string, action: HostAction, participant?: string) {
    return (await this.db.transaction(async () => {
      const game = required((await this.game(gameId)))
      if (game.owner !== owner) throw new Problem(404, 'Room not found.')
      const active = !['COMPLETED', 'CANCELLED', 'FINAL_PODIUM'].includes(game.phase)
      if (action === 'next' && game.phase === 'FINAL_PODIUM') {
        await this.phase(gameId, 'COMPLETED')
        return
      }
      if (action === 'finish' && (game.phase === 'FINAL_PODIUM' || game.phase === 'COMPLETED')) return
      if (!active) throw new Problem(409, 'The room has ended.')
      if (action === 'lock' && game.phase === 'LOBBY') {
        await this.db.run('UPDATE games SET locked=1-locked,updated=? WHERE id=?', this.clock(), gameId)
      } else if (action === 'remove' && game.phase === 'LOBBY' && participant) {
        await this.db.run('UPDATE participants SET removed=1 WHERE game_id=? AND id=?', gameId, participant)
      } else if (action === 'cancel') await this.phase(gameId, 'CANCELLED')
      else if (action === 'finish' && game.phase !== 'LOBBY') {
        if (game.phase === 'QUESTION_INTRO')
          await this.db.run(
            'UPDATE rounds SET skipped=1 WHERE game_id=? AND question_index=?',
            gameId,
            game.question_index,
          )
        await this.finalize(game)
      } else if (action === 'start' && game.phase === 'LOBBY') {
        if (!(await this.participants(gameId)).length)
          throw new Problem(409, 'Wait for at least one player to join.')
        await this.intro(gameId, 0)
      } else if (
        action === 'skip' &&
        ['QUESTION_INTRO', 'QUESTION_ACTIVE', 'QUESTION_CLOSED'].includes(game.phase)
      ) {
        await this.db.run(
          'UPDATE rounds SET skipped=1 WHERE game_id=? AND question_index=?',
          gameId,
          game.question_index,
        )
        await this.phase(gameId, 'ANSWER_REVEAL')
      } else if (action === 'reveal' && ['QUESTION_ACTIVE', 'QUESTION_CLOSED'].includes(game.phase))
        await this.phase(gameId, 'ANSWER_REVEAL')
      else if (action === 'next' && game.phase === 'ANSWER_REVEAL')
        await this.phase(gameId, 'ROUND_LEADERBOARD')
      else if (action === 'next' && game.phase === 'ROUND_LEADERBOARD') {
        if (game.question_index + 1 < (JSON.parse(game.questions) as Question[]).length)
          await this.intro(gameId, game.question_index + 1)
        else await this.finalize(game)
      } else throw new Problem(409, 'This action is unavailable at the current stage.')
    }))
  }

  private async intro(gameId: string, index: number) {
    await this.db.run('INSERT INTO rounds(game_id,question_index) VALUES (?,?)', gameId, index)
    await this.db.run('UPDATE games SET question_index=?,locked=1 WHERE id=?', index, gameId)
    const now = this.clock()
    await this.phase(gameId, 'QUESTION_INTRO', now, now + this.introMs)
  }

  async answer(gameId: string, raw: string, questionId: string, selected: string[]) {
    const received = this.clock()
    return (await this.db.transaction(async () => {
      const game = required((await this.game(gameId)))
      const player = (await this.player(gameId, raw))
      if (!player) throw new Problem(403, 'Your player session is unavailable.')
      const now = received
      if (
        game.phase !== 'QUESTION_ACTIVE' ||
        game.started === null ||
        game.deadline === null ||
        now >= game.deadline
      )
        throw new Problem(409, 'This question is closed.')
      const question = (JSON.parse(game.questions) as Question[])[game.question_index]
      if (question.id !== questionId) throw new Problem(409, 'This question has changed.')
      if (
        (await this.db.one(
          'SELECT selected FROM answers WHERE game_id=? AND participant_id=? AND question_index=?',
          gameId,
          player.id,
          game.question_index,
        ))
      )
        throw new Problem(409, 'Your answer is already locked.')
      const elapsed = Math.max(0, now - game.started)
      let result
      try {
        result = scoreAnswer(question, selected, elapsed)
      } catch (error) {
        throw new Problem(422, (error as Error).message)
      }
      await this.db.run(
        'INSERT INTO answers VALUES (?,?,?,?,?,?,?)',
        gameId,
        player.id,
        game.question_index,
        JSON.stringify(selected),
        Number(result.correct),
        result.points,
        elapsed,
      )
      const answered = required(
        (await this.db.one<{ count: number }>(
          'SELECT count(*) AS count FROM answers WHERE game_id=? AND question_index=?',
          gameId,
          game.question_index,
        )),
      ).count
      if (answered >= (await this.participants(gameId)).length)
        await this.phase(gameId, 'QUESTION_CLOSED', null, now + 650)
    }))
  }

  private async standings(gameId: string, last: number) {
    const rounds = (await this.db.all<Round>(
      'SELECT question_index,skipped FROM rounds WHERE game_id=?',
      gameId,
    ))
    const skipped = new Set(rounds.filter((r) => r.skipped).map((r) => r.question_index))
    const answers = (await this.db
      .all<Answer>('SELECT * FROM answers WHERE game_id=? AND question_index<=?', gameId, last))
      .filter((a) => !skipped.has(a.question_index))
    const byPlayer = new Map<string, Answer[]>()
    for (const answer of answers) {
      if (!byPlayer.has(answer.participant_id)) byPlayer.set(answer.participant_id, [])
      byPlayer.get(answer.participant_id)!.push(answer)
    }
    const players = (await this.participants(gameId))
    const rank = (upto: number) =>
      players
        .map((p) => {
          const eligible = (byPlayer.get(p.id) ?? []).filter((a) => a.question_index <= upto)
          const correct = eligible.filter((a) => a.correct)
          return {
            id: p.id,
            student: p.student_id ?? undefined,
            name: p.display_name,
            avatar: p.avatar,
            score: eligible.reduce((sum, a) => sum + a.points, 0),
            correct: correct.length,
            correctTime: correct.reduce((sum, a) => sum + a.elapsed, 0),
            answered: eligible.length,
            streak: calculateStreak(eligible, upto, skipped),
            latest: eligible.find((a) => a.question_index === upto)?.points ?? 0,
            rank: 0,
            movement: 0,
          }
        })
        .sort((a, b) => compareRank({ ...a, id: a.student ?? a.id }, { ...b, id: b.student ?? b.id }))
        .map((p, i) => ({ ...p, rank: i + 1 }))
    const current = rank(last)
    const previous = new Map(last > 0 ? rank(last - 1).map((p) => [p.id, p.rank]) : [])
    return current.map((p) => ({ ...p, movement: (previous.get(p.id) ?? p.rank) - p.rank }))
  }

  private async finalize(game: Game) {
    const questions = required(
      (await this.db.one<{ count: number }>(
        'SELECT count(*) AS count FROM rounds WHERE game_id=? AND skipped=0',
        game.id,
      )),
    ).count
    const rankings = (await this.standings(game.id, game.question_index))
    for (const rank of rankings)
      await this.db.run(
        'INSERT INTO results VALUES (?,?,?,?,?,?,?,?)',
        game.id,
        rank.id,
        rank.score,
        rank.correct,
        rank.correctTime,
        rank.answered,
        questions,
        rank.rank,
      )
    const now = this.clock()
    await this.db.run(
      `UPDATE games SET phase='FINAL_PODIUM',completed=?,updated=?,deadline=?,started=NULL,invalidated=? WHERE id=?`,
      now,
      now,
      now + 7000,
      Number(questions === 0),
      game.id,
    )
  }

  async snapshot(game: Game) {
    const questions = JSON.parse(game.questions) as Question[]
    const q = questions[game.question_index]
    const visible = [
      'QUESTION_ACTIVE',
      'QUESTION_CLOSED',
      'ANSWER_REVEAL',
      'ROUND_LEADERBOARD',
    ].includes(game.phase)
    const showReveal = ['ANSWER_REVEAL', 'ROUND_LEADERBOARD', 'FINAL_PODIUM', 'COMPLETED'].includes(
      game.phase,
    )
    const showRank = ['ROUND_LEADERBOARD', 'FINAL_PODIUM', 'COMPLETED'].includes(game.phase)
    const players = (await this.participants(game.id))
    const round = (await this.db.one<Round>(
      'SELECT question_index,skipped FROM rounds WHERE game_id=? AND question_index=?',
      game.id,
      game.question_index,
    ))
    const answers = q
      ? (await this.db.all<Answer>(
          'SELECT * FROM answers WHERE game_id=? AND question_index=?',
          game.id,
          game.question_index,
        ))
      : []
    const rankings = (await this.standings(game.id, showReveal ? game.question_index : game.question_index - 1))
    return { questions, q, visible, showReveal, showRank, players, round, answers, rankings }
  }

  async state(game: Game, viewer: Player, connected: Set<string>, joinOrigin?: string, snapshot?: Awaited<ReturnType<GameEngine['snapshot']>>): Promise<GameState> {
    const { questions, q, visible, showReveal, showRank, players, round, answers, rankings } = snapshot ?? await this.snapshot(game)
    const me = viewer.role === 'student' ? players.find((p) => p.id === viewer.id) : undefined
    const ownAnswer = me ? answers.find((a) => a.participant_id === me.id) : undefined
    const ownRank = me ? rankings.find((r) => r.id === me.id) : undefined
    const host = viewer.role === 'host'
    const counts = Object.fromEntries(q?.answers.map((a) => [a.id, 0]) ?? [])
    if (showReveal && !round?.skipped) {
      for (const a of answers)
        for (const selected of JSON.parse(a.selected) as string[]) counts[selected]++
    }
    const safeRank = ({ student: _student, ...entry }: Ranking) => entry
    const state: GameState = {
      id: game.id,
      title: game.title,
      course: game.course,
      group: game.group_name,
      groupId: game.group_id,
      assignmentId: game.assignment_id,
      pin: host ? game.pin : undefined,
      joinOrigin: host ? joinOrigin : undefined,
      ranked: Boolean(game.ranked),
      locked: Boolean(game.locked),
      phase: game.phase,
      index: game.question_index,
      total: questions.length,
      now: this.clock(),
      deadline: game.deadline,
      started: game.started,
      players: players.map((p) => ({
        id: p.id,
        name: p.display_name,
        avatar: p.avatar,
        connected: connected.has(p.id),
      })),
      submitted: answers.length,
      rankings: showRank ? (host ? rankings : rankings.slice(0, 3)).map(safeRank) : undefined,
      reveal:
        showReveal && q
          ? {
              correct: round?.skipped ? [] : q.answers.filter((a) => a.correct).map((a) => a.id),
              counts,
              explanation: round?.skipped ? '' : q.explanation,
              skipped: Boolean(round?.skipped),
            }
          : undefined,
      me: me
        ? {
            id: me.id,
            name: me.display_name,
            avatar: me.avatar,
            member: Boolean(me.student_id),
            score: ownRank?.score ?? 0,
            rank: showReveal || game.question_index > 0 ? ownRank?.rank : undefined,
            streak: ownRank?.streak ?? 0,
            selected: ownAnswer ? (JSON.parse(ownAnswer.selected) as string[]) : undefined,
            correct: showReveal && !round?.skipped && ownAnswer ? Boolean(ownAnswer.correct) : undefined,
            latest: showReveal ? ownRank?.latest : undefined,
          }
        : undefined,
    }
    if (q && visible) {
      const { answers: options, explanation: _explanation, ...publicFields } = q
      const safe = options.map(({ correct: _correct, ...option }) => option)
      if (q.shuffle)
        safe.sort((a, b) => hash(game.id + q.id + a.id).localeCompare(hash(game.id + q.id + b.id)))
      state.question = { ...publicFields, answers: safe }
    }
    return state
  }
}
