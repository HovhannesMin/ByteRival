import { recordMastery } from './learning-analytics'
import { characterIsSelectable, selectableCharacters } from '../shared/characters'
import { randomInt } from 'node:crypto'
import {
  streakStats,
  quizIssue,
  scoreAnswer,
  type GameState,
  type HostAction,
  type Phase,
  type Question,
  type Ranking,
} from '../shared/model'
import { hash, id, Problem, required, token, type DB } from './db'
import { roomBatch, type Outcome } from './room-batch'
import { type ArenaTheme } from '../shared/arena-style'
import { lightningTimes, type PracticeMode } from '../shared/practice'
import { selectPracticeQuestions } from './practice'
import { freezeQuizVersion, publicationJoins, publishedCourse, publishedDescription, publishedQuestions, publishedRanking, publishedTitle } from './quiz-publication'
import { publicQuestion, playerQuestion } from './answer-order'
import { allowNewRooms, controlSettings } from './control-policy'
import { buildAchievements } from './achievements'
import { questionForRanking, rankSession } from './ranking'
import type { RankingMode } from '../shared/ranking'
import type { MonitoringMode } from '../shared/integrity'
import type { AnswerReceipt, DraftUpdate } from '../shared/answer-policy'
import { finalizeDraft, partialDetails, saveDraftBatch, selectedDraft, updateDraft, type DraftRow } from './answer-drafts'

type Game = {
  id: string
  arena_theme: ArenaTheme
  monitoring: MonitoringMode
  fullscreen_monitoring: number
  assignment_id: string
  game_mode: PracticeMode
  ranking_mode: RankingMode
  lightning_seconds: number | null
  account_only: number
  quiz_guest: number
  title: string
  course: string
  group_id: string
  group_name: string
  group_archived: number
  course_archived: number
  owner: string
  quiz_owner: string
  student_host: string | null
  live_enabled: number
  live_audience: 'registered' | 'guest' | null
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
  answer_policy: 1 | 2
  retain_answers: 0 | 1
  integrity_policy: 1 | 2
  paused_at: number | null
  paused_ms: number
  resumed_at: number | null
}
type Participant = {
  id: string
  student_id: string | null
  linked_student_id?: string | null
  display_name: string
  avatar: number
  token_hash: string
  removed: number
  guest_workspace: number
}
type Answer = {
  participant_id: string
  question_index: number
  selected: string
  correct: number
  points: number
  elapsed: number
}
type Round = { question_index: number; skipped: number; is_poll: number }
type Player = { id: string; role: 'host' | 'student' }

type JoinInput = { pin: string; code?: string; guest?: string; nickname?: string; avatar?: number }
type JoinRequest = { input: JoinInput; guestOnly: boolean; accountDigest?: string; existingToken?: (room: string) => string | undefined }
type JoinResult = { gameId: string; raw: string }
type AnswerRequest = DraftUpdate & { digest: string; question: string; selected: string[]; received: number; retry: boolean }
type AnswerResult = { receipt: AnswerReceipt; readinessChanged: boolean } | undefined
const normalizedCode = (code: string) => hash(code.replace(/[\s-]/g, '').toUpperCase())
const normalizeName = (name: string) => name.normalize('NFKC').toLowerCase()

const guestGrant = `EXISTS (SELECT 1 FROM guest_quiz_permissions gp JOIN quiz_versions gv ON gv.id=gp.version_id
  WHERE gp.quiz_id=q.id AND gv.quiz_id=q.id AND gv.title=${publishedTitle} AND gv.questions=${publishedQuestions}
    AND gp.description=${publishedDescription})`
const gameQuery = `SELECT x.*,v.title,v.questions,c.title AS course,c.owner,g.id AS group_id,g.name AS group_name,g.archived AS group_archived,c.archived AS course_archived,
  q.owner AS quiz_owner,sr.host_id AS student_host,sr.audience AS live_audience,
  CASE WHEN q.status='published' AND lp.version_id=x.version_id AND qc.archived=0 AND
    v.title=${publishedTitle} AND v.questions=${publishedQuestions} AND (sr.audience='registered' OR lp.guests=1) THEN 1 ELSE 0 END AS live_enabled,
  CASE WHEN q.status='published' AND ${guestGrant} THEN 1 ELSE 0 END AS quiz_guest
  FROM games x JOIN quiz_versions v ON v.id=x.version_id JOIN assignments a ON a.id=x.assignment_id
  JOIN groups g ON g.id=a.group_id JOIN courses c ON c.id=g.course_id JOIN quizzes q ON q.id=a.quiz_id ${publicationJoins}
  LEFT JOIN courses qc ON qc.id=${publishedCourse} LEFT JOIN student_live_rooms sr ON sr.game_id=x.id
  LEFT JOIN student_live_permissions lp ON lp.quiz_id=q.id`
const guestPermitted = (game: Game) => Boolean(game.guests && !game.ranked && !game.account_only &&
  !game.group_archived && !game.course_archived && (game.student_host
    ? game.live_audience==='guest' && game.live_enabled : game.answer_policy === 1 || game.quiz_guest))
const admissionMode = (game: Game) => guestPermitted(game) ? 'guest' as const
  : game.account_only || game.group_archived || game.course_archived || (game.answer_policy === 2 && !game.ranked)
    ? 'account' as const : 'nickname' as const
export const activeGamePlayer = `NOT EXISTS (
  SELECT 1 FROM participant_account_sessions bound
  WHERE bound.game_id=p.game_id AND bound.participant_id=p.id
    AND NOT EXISTS (SELECT 1 FROM student_sessions ss JOIN students s ON s.id=ss.student_id
      WHERE ss.digest=bound.digest AND ss.expires>? AND s.archived=0
      AND NOT EXISTS (SELECT 1 FROM account_blocks b WHERE b.role='student' AND b.account_id=ss.student_id))
)`
const idleExpiry = 12 * 60 * 60 * 1000
const podiumLifetime = 15 * 60_000
const podiumLimit = 100
type FinalRanking = ReturnType<GameEngine['rankAnswers']>[number]
type FinalPodium = { rankings: FinalRanking[]; awards: ReturnType<typeof buildAchievements>; rankingMode: RankingMode; expires: number }

export class GameEngine {
  private readonly podiums = new Map<string, FinalPodium>()
  private readonly joinBatch: (pin: string, input: JoinRequest) => Promise<JoinResult>
  private readonly answerBatch: ReturnType<typeof roomBatch<AnswerRequest, AnswerResult>>
  private readonly socketBatch: (game: string, digest: string) => Promise<string | undefined>
  constructor(
    private db: DB,
    private clock = Date.now,
    private introMs = 3000,
    private editableAnswers = true,
  ) {
    this.joinBatch = roomBatch(db, (pin, requests) => this.joinMany(pin, requests))
    this.answerBatch = roomBatch(db, (game, requests) => this.answerMany(game, requests))
    this.socketBatch = roomBatch(db, async (game, digests) => {
      const players = await db.all<{ id: string; token_hash: string }>(
        `SELECT p.id,p.token_hash FROM participants p WHERE p.game_id=? AND p.removed=0
        AND p.token_hash IN (${digests.map(() => '?').join(',')}) AND ${activeGamePlayer}`, game, ...digests, Date.now(),
      )
      const byToken = new Map(players.map((p) => [p.token_hash, p.id]))
      return digests.map((digest) => ({ value: byToken.get(digest) }))
    })
  }
  socketPlayer(game: string, raw: string) {
    return this.socketBatch(game, hash(raw))
  }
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
      `SELECT p.* FROM participants p WHERE p.game_id=? AND p.token_hash=? AND p.removed=0 AND ${activeGamePlayer}`,
      gameId,
      hash(raw),
      Date.now(),
    ))
  }

  private podium(gameId: string) {
    const podium = this.podiums.get(gameId)
    return podium && podium.expires > this.clock() ? podium : undefined
  }

  async temporaryPlayerResult(gameId: string, raw: string) {
    const podium = this.podium(gameId)
    if (!podium) return undefined
    const player = await this.player(gameId, raw)
    const index = podium.rankings.findIndex((row) => row.id === player?.id)
    const row = podium.rankings[index]
    if (!row) return undefined
    const { name, avatar, rank, score, correct, questions } = row
    return { name, avatar, rank, score, correct, questions, rankingMode: podium.rankingMode, performance: podium.awards[index] }
  }

  async create(owner: string, assignment: string, ranked: boolean, guests: boolean, theme: ArenaTheme = 'cyberpunk', monitoring: MonitoringMode = 'monitoring', fullscreenMonitoring = false,
    options: { mode?: PracticeMode; lightningSeconds?: number; accountOnly?: boolean; rankingMode?: RankingMode;
      studentHost?: { account: string; audience: 'registered' | 'guest' } } = {}) {
    return (await this.db.transaction(async () => {
      const settings=await allowNewRooms(this.db)
      if (guests && !settings.guests) throw new Problem(403,'Guest access is disabled.')
      const quiz = required(
        (await this.db.one<{ id: string; title: string; questions: string; status: string; ranking_mode: RankingMode; official: number; guest: number }>(
          `SELECT q.id,${publishedTitle} AS title,${publishedQuestions} AS questions,q.status,
          ${publishedRanking} AS ranking_mode,COALESCE(pub.official,1) AS official,
          CASE WHEN ${guestGrant} THEN 1 ELSE 0 END AS guest
        FROM assignments a JOIN quizzes q ON q.id=a.quiz_id ${publicationJoins} JOIN groups g ON g.id=a.group_id
        JOIN courses c ON c.id=g.course_id JOIN courses qc ON qc.id=${publishedCourse}
        WHERE a.id=? AND (q.owner=? OR (?=1 AND g.id='auriqade-public-practice')) AND c.owner=?
          AND g.archived=0 AND c.archived=0 AND qc.archived=0`,
          assignment, owner, Number(Boolean(options.studentHost)), owner,
        )),
      )
      if (quiz.status !== 'published') throw new Problem(409, 'Publish the quiz before hosting.')
      if (ranked && !quiz.official) throw new Problem(403, 'Official Classroom access is disabled for this quiz.')
      const mode = options.mode ?? 'classic'
      if (mode !== 'classic' && options.rankingMode === 'accuracy')
        throw new Problem(422, 'Ranking mode is configurable in Classic games.')
      const rankingMode = mode === 'classic' ? options.rankingMode ?? quiz.ranking_mode : 'speed'
      const lightningSeconds = mode === 'lightning' ? options.lightningSeconds ?? 10 : null
      if (lightningSeconds !== null && !lightningTimes.some((value) => value === lightningSeconds))
        throw new Problem(422, 'Choose a supported Lightning duration.')
      const source = JSON.parse(quiz.questions) as Question[]
      const questions = mode === 'classic' ? source : selectPracticeQuestions(source, mode)
        .map((question) => lightningSeconds === null ? question : { ...question, seconds: lightningSeconds })
      const frozen = mode === 'classic' ? quiz.questions : JSON.stringify(questions)
      const issue = quizIssue({ questions })
      if (issue) throw new Problem(422, issue)
      if (options.accountOnly && guests) throw new Problem(422, 'Verified-account rooms cannot admit guests.')
      if (ranked && guests) throw new Problem(422, 'Guest access is available in practice rooms.')
      if (guests && this.editableAnswers && !quiz.guest && !options.studentHost)
        throw new Problem(422, 'Enable Public Guest Access on the published quiz first.')
      const now = this.clock()
      const versionId = await freezeQuizVersion(this.db, { id: quiz.id, title: quiz.title, questions: frozen }, now)
      await this.db.run(`DELETE FROM answers WHERE game_id IN (
        SELECT id FROM games WHERE retain_answers=0 AND completed IS NULL AND phase!='CANCELLED' AND updated<=?)`, now - idleExpiry)
      await this.db.run(`DELETE FROM answer_drafts WHERE game_id IN (
        SELECT id FROM games WHERE completed IS NULL AND phase!='CANCELLED' AND updated<=?)`, now - idleExpiry)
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
            `SELECT id FROM games WHERE pin=? AND phase NOT IN ('COMPLETED','CANCELLED','FINAL_PODIUM')
             UNION ALL SELECT id FROM practice_rooms WHERE pin=? AND phase IN ('lobby','question','reveal') LIMIT 1`,
            candidate,
            candidate,
          ))
        )
          pin = candidate
      }
      if (!pin) throw new Problem(503, 'No game PINs are available. Try again.')
      const gameId = id()
      await this.db.run(
        `INSERT INTO games(id,assignment_id,version_id,pin,phase,ranked,guests,created,updated,arena_theme,monitoring,fullscreen_monitoring,game_mode,lightning_seconds,account_only,ranking_mode,answer_policy,integrity_policy,retain_answers) VALUES (?,?,?,?,'LOBBY',?,?,?,?,?,?,?,?,?,?,?,?,?,0)`,
        gameId,
        assignment,
        versionId,
        pin,
        Number(ranked),
        Number(guests),
        now,
        now,
        theme,
        monitoring,
        Number(fullscreenMonitoring && monitoring !== 'off'),
        mode, lightningSeconds, Number(Boolean(options.accountOnly)), rankingMode, this.editableAnswers || options.studentHost ? 2 : 1, this.editableAnswers ? 2 : 1,
      )
      if (options.studentHost)
        await this.db.run('INSERT INTO student_live_rooms VALUES (?,?,?)', gameId, options.studentHost.account, options.studentHost.audience)
      return { id: gameId, pin }
    }))
  }

  async join(input: JoinInput, existingToken?: (room: string) => string | undefined, accountDigest?: string, guestOnly = false) {
    return this.joinBatch(input.pin, { input, existingToken, accountDigest, guestOnly })
  }

  private async gameByPin(pin: string) {
    return required(await this.db.one<Game>(
      `${gameQuery} WHERE x.pin=? AND x.phase NOT IN ('COMPLETED','CANCELLED','FINAL_PODIUM') AND x.updated>?`,
      pin, this.clock() - idleExpiry), 'This PIN is unavailable or the game has ended.')
  }

  async admission(pin: string) {
    const game = await this.gameByPin(pin)
    if (game.student_host && !game.live_enabled) throw new Problem(404, 'This PIN is unavailable or the game has ended.')
    const settings=await controlSettings(this.db)
    return { mode:settings.guests?admissionMode(game):'account' as const, answerPolicy: game.answer_policy }
  }

  private async joinMany(pin: string, requests: JoinRequest[]) {
    return this.db.transaction(async () => {
      const game = await this.gameByPin(pin)
      if (game.student_host && !game.live_enabled) throw new Problem(404, 'This PIN is unavailable or the game has ended.')
      const settings=await controlSettings(this.db)
      const mode = settings.guests?admissionMode(game):'account'
      const codeHashes = [...new Set(requests.flatMap(({ input }) => input.code ? [normalizedCode(input.code)] : []))]
      const students = codeHashes.length
        ? await this.db.all<{ id: string; display_name: string; avatar: number; code_hash: string }>(
            `SELECT s.id,s.display_name,s.avatar,s.code_hash
            FROM students s JOIN memberships m ON m.student_id=s.id
            JOIN groups g ON g.id=m.group_id JOIN courses c ON c.id=g.course_id
            WHERE m.group_id=? AND s.owner=? AND s.archived=0 AND m.archived=0 AND g.archived=0
            AND c.archived=0 AND s.code_hash IN (${codeHashes.map(() => '?').join(',')})`,
            game.group_id, game.owner, ...codeHashes,
          )
        : []
      const studentsByCode = new Map(students.map((s) => [s.code_hash, s]))
      const digests = [...new Set(requests.flatMap((request) => request.accountDigest ? [request.accountDigest] : []))]
      type SignedPlayer = { digest: string; id: string; display_name: string; avatar: number }
      const livePlayers = game.student_host && digests.length ? await this.db.all<SignedPlayer>(
        `SELECT ss.digest,s.id,s.display_name,s.avatar FROM student_sessions ss JOIN student_accounts a ON a.student_id=ss.student_id
        JOIN students s ON s.id=a.student_id WHERE a.verified_at IS NOT NULL AND s.archived=0 AND ss.expires>?
        AND NOT EXISTS (SELECT 1 FROM account_blocks b WHERE b.role='student' AND b.account_id=s.id)
        AND ss.digest IN (${digests.map(() => '?').join(',')})`, Date.now(), ...digests) : []
      const signedPlayers = digests.length && !game.student_host ? await this.db.all<SignedPlayer>(
        `SELECT ss.digest,s.id,s.display_name,s.avatar FROM student_sessions ss
          JOIN students account ON account.id=ss.student_id AND account.archived=0
          JOIN memberships m ON m.group_id=? AND m.archived=0
          JOIN groups g ON g.id=m.group_id AND g.archived=0
          JOIN courses c ON c.id=g.course_id AND c.archived=0
          JOIN students s ON s.id=m.student_id AND s.owner=c.owner AND s.archived=0
          WHERE c.owner=? AND ss.expires>? AND ss.digest IN (${digests.map(() => '?').join(',')})
          AND NOT EXISTS (SELECT 1 FROM account_blocks b WHERE b.role='student' AND b.account_id=ss.student_id)
          AND (s.id=ss.student_id OR EXISTS (SELECT 1 FROM student_account_links l
            WHERE l.student_id=s.id AND l.account_id=ss.student_id AND l.owner=c.owner))`,
        game.group_id, game.owner, Date.now(), ...digests) : []
      const studentsByAccount = new Map([...signedPlayers,...livePlayers].map((student) => [student.digest, student]))
      const participants = await this.db.all<Participant>('SELECT * FROM participants WHERE game_id=?', game.id)
      const existingLive = game.student_host ? await this.db.all<{ account_id:string;participant_id:string }>(
        'SELECT account_id,participant_id FROM student_live_players WHERE game_id=?',game.id) : []
      const byId = new Map(participants.map(player=>[player.id,player]))
      const byLive = new Map(existingLive.map(row=>[row.account_id,byId.get(row.participant_id)!]))
      const addedLive: [string,string][] = []
      const byStudent = new Map(participants.filter((p) => p.student_id).map((p) => [p.student_id, p]))
      const byToken = new Map(participants.filter((p) => !p.removed).map((p) => [p.token_hash, p]))
      const activeCount = participants.filter((p) => !p.removed).length
      const nicknames = new Set(participants.filter((p) => !p.removed).map((p) => normalizeName(p.display_name)))
      const added = new Map<string, Participant>()
      const rotated = new Map<string, string>()
      const bindings = new Map((await this.db.all<{participant_id:string;digest:string}>(
        'SELECT participant_id,digest FROM participant_account_sessions WHERE game_id=?',game.id,
      )).map((binding) => [binding.participant_id,binding.digest]))
      const changedBindings = new Map<string,string>()
      const bind = (player:string, digest:string) => { bindings.set(player,digest);changedBindings.set(player,digest) }
      const outcomes: Outcome<JoinResult>[] = []
      for (const { input, existingToken, accountDigest: requestedAccount, guestOnly } of requests) {
        let accountDigest = requestedAccount
        try {
          if ((guestOnly && (mode !== 'guest' || accountDigest || input.code)) ||
              (!guestOnly && mode === 'account' && !accountDigest && (!input.code || game.account_only)))
            throw new Problem(403, 'This room requires an authorized student account.')
          if (input.avatar !== undefined && !characterIsSelectable(input.avatar)) throw new Problem(422, 'Choose a character from the approved collection.')
          const student = accountDigest ? studentsByAccount.get(accountDigest)
            : input.code ? studentsByCode.get(normalizedCode(input.code)) : undefined
          const fallback = mode === 'guest' && !student && !input.code && Boolean(input.nickname)
          const isGuest = guestOnly || (game.answer_policy === 2 && mode === 'guest' && !student && !input.code)
          if ((accountDigest && !student && !fallback) || (game.account_only && !accountDigest))
            throw new Problem(403, 'Sign in with a student account verified for this group.')
          if (fallback) accountDigest = undefined
          const nickname = input.nickname ?? (game.guests ? input.guest : undefined)
          if (input.code && !student) throw new Problem(403, 'This access code is invalid for the room.')
          if (!student && !nickname) {
            if (input.guest) throw new Problem(403, 'This access code is invalid for the room.')
            throw new Problem(422, 'Choose a nickname to join.')
          }
          const priorToken = existingToken?.(game.id)
          const priorHash = priorToken ? hash(priorToken) : undefined
          const cookiePlayer = priorHash ? byToken.get(priorHash) : undefined
          const prior = student ? (game.student_host ? byLive.get(student.id) : byStudent.get(student.id))
            : isGuest && cookiePlayer && (cookiePlayer.student_id || bindings.has(cookiePlayer.id)) ? undefined : cookiePlayer
          if (prior?.removed) throw new Problem(403, 'The lecturer removed this participant.')
          const binding = prior && bindings.get(prior.id)
          if (binding && !accountDigest) throw new Problem(403, 'Sign in with a student account verified for this group.')
          if (priorToken && prior && prior.token_hash === priorHash && binding === accountDigest) {
            outcomes.push({ value: { gameId: game.id, raw: priorToken } })
            continue
          }
          if (!prior && (game.phase !== 'LOBBY' || game.locked))
            throw new Problem(409, 'The room is no longer accepting new players.')
          if (!prior && activeCount + added.size >= (game.student_host ? Math.min(60,settings.roomPlayers) : settings.roomPlayers))
            throw new Problem(409,'This room is full.')
          if (!student && nickname && !prior && nicknames.has(normalizeName(nickname)))
            throw new Problem(409, 'That nickname is already in use in this room.')
          const raw = token()
          const tokenHash = hash(raw)
          if (prior) {
            byToken.delete(prior.token_hash)
            prior.token_hash = tokenHash
            byToken.set(tokenHash, prior)
            if (!added.has(prior.id)) rotated.set(prior.id, tokenHash)
            if (accountDigest) bind(prior.id,accountDigest)
          } else {
            const player: Participant = {
              id: id(), student_id: game.student_host ? null : student?.id ?? null, display_name: student?.display_name ?? nickname!,
              avatar: student?.avatar ?? input.avatar ?? selectableCharacters[randomInt(selectableCharacters.length)], token_hash: tokenHash, removed: 0, guest_workspace: Number(isGuest),
            }
            if (student && game.student_host) {
              byLive.set(student.id,player)
              addedLive.push([student.id,player.id])
            } else if (student) byStudent.set(student.id, player)
            byToken.set(tokenHash, player)
            nicknames.add(normalizeName(player.display_name))
            added.set(player.id, player)
            if (accountDigest) bind(player.id,accountDigest)
          }
          outcomes.push({ value: { gameId: game.id, raw } })
        } catch (error) {
          if (!(error instanceof Problem)) throw error
          outcomes.push({ error })
        }
      }
      if (added.size) {
        const players = [...added.values()]
        const now = this.clock()
        await this.db.run(
          'INSERT INTO participants(id,game_id,student_id,display_name,avatar,token_hash,joined,guest_workspace) VALUES ' +
            players.map(() => '(?,?,?,?,?,?,?,?)').join(','),
          ...players.flatMap((p) => [p.id, game.id, p.student_id, p.display_name, p.avatar, p.token_hash, now, p.guest_workspace]),
        )
      }
      for (const [player, digest] of rotated)
        await this.db.run('UPDATE participants SET token_hash=? WHERE id=?', digest, player)
      for (const [account, participant] of addedLive)
        await this.db.run('INSERT INTO student_live_players VALUES (?,?,?)',game.id,participant,account)
      if (changedBindings.size) await this.db.run(
        'INSERT INTO participant_account_sessions(game_id,participant_id,digest) VALUES ' +
        [...changedBindings].map(() => '(?,?,?)').join(',') +
        ' ON CONFLICT(game_id,participant_id) DO UPDATE SET digest=excluded.digest',
        ...[...changedBindings].flatMap(([player,digest]) => [game.id,player,digest]),
      )
      return outcomes
    })
  }

  private async phase(
    gameId: string,
    phase: Phase,
    started: number | null = null,
    deadline: number | null = null,
  ) {
    await this.db.run(
      'UPDATE games SET phase=?,updated=?,started=?,deadline=?,paused_at=NULL WHERE id=?',
      phase,
      this.clock(),
      started,
      deadline,
      gameId,
    )
  }

  async advance() {
    const now = this.clock()
    for (const [id, podium] of this.podiums) if (podium.expires <= now) this.podiums.delete(id)
    const changed = new Set<string>()
    const games = (await this.db.all<{ id: string }>(
      `SELECT id FROM games WHERE (paused_at IS NULL AND deadline<=? AND phase IN
      ('QUESTION_INTRO','QUESTION_ACTIVE','QUESTION_CLOSED','FINAL_PODIUM')) OR (completed IS NULL AND updated<=? AND phase!='CANCELLED')`,
      now,
      now - idleExpiry,
    ))
    for (const { id: gameId } of games) {
      await this.db.transaction(async () => {
        const game = (await this.game(gameId))
        if (!game) return
        if (game.phase !== 'FINAL_PODIUM' && game.phase !== 'COMPLETED' && game.phase !== 'CANCELLED' && game.updated <= now - idleExpiry) {
          await this.discardSubmissions(game)
          await this.phase(gameId, 'CANCELLED')
        } else if (game.paused_at === null && game.deadline !== null && now >= game.deadline) {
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
          } else if (game.phase === 'QUESTION_ACTIVE') {
            await this.finalizeDrafts(game)
            await this.phase(gameId, 'QUESTION_CLOSED', null, now + 350)
          }
          else if (game.phase === 'QUESTION_CLOSED') await this.phase(gameId, 'ANSWER_REVEAL')
          else if (game.phase === 'FINAL_PODIUM') await this.phase(gameId, 'COMPLETED')
        }
        changed.add(gameId)
      })
    }
    return changed
  }

  async action(gameId: string, owner: string, action: HostAction, participant?: string, studentHost = false) {
    this.answerBatch.seal(gameId)
    const podium = await this.db.transaction(async () => {
      const game = required((await this.game(gameId)))
      if (studentHost ? game.student_host !== owner : game.student_host || game.owner !== owner)
        throw new Problem(404, 'Room not found.')
      if (studentHost && !game.live_enabled && action !== 'cancel' && action !== 'finish')
        throw new Problem(409, 'This quiz is unavailable for student hosting.')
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
      } else if (action === 'cancel') {
        await this.discardSubmissions(game)
        await this.phase(gameId, 'CANCELLED')
      } else if ((action === 'pause' || action === 'resume') && game.phase === 'QUESTION_ACTIVE' && game.answer_policy === 2) {
        const now = this.clock()
        if (action === 'pause' && game.paused_at === null && now < game.deadline!)
          await this.db.run('UPDATE games SET paused_at=?,updated=? WHERE id=?', now, now, gameId)
        else if (action === 'resume' && game.paused_at !== null) {
          const duration = now - game.paused_at
          const deadline = game.deadline! + duration
          await this.db.run('UPDATE games SET paused_at=NULL,resumed_at=?,paused_ms=paused_ms+?,deadline=?,updated=? WHERE id=?',
            now, duration, deadline, now, gameId)
          await this.db.run('UPDATE rounds SET deadline=? WHERE game_id=? AND question_index=?',deadline,gameId,game.question_index)
        } else throw new Problem(409, 'This action is unavailable at the current stage.')
      } else if (action === 'finish' && game.phase !== 'LOBBY') {
        if (game.phase === 'QUESTION_ACTIVE') await this.finalizeDrafts(game)
        if (game.phase === 'QUESTION_INTRO')
          await this.db.run(
            'UPDATE rounds SET skipped=1 WHERE game_id=? AND question_index=?',
            gameId,
            game.question_index,
          )
        return this.finalize(game)
      } else if (action === 'start' && game.phase === 'LOBBY') {
        if (!(await this.participants(gameId)).length)
          throw new Problem(409, 'Wait for at least one player to join.')
        await this.intro(gameId, 0)
      } else if (
        action === 'skip' &&
        ['QUESTION_INTRO', 'QUESTION_ACTIVE', 'QUESTION_CLOSED'].includes(game.phase)
      ) {
        await this.clearDrafts(game)
        await this.db.run(
          'UPDATE rounds SET skipped=1 WHERE game_id=? AND question_index=?',
          gameId,
          game.question_index,
        )
        await this.phase(gameId, 'ANSWER_REVEAL')
      } else if (action === 'reveal' && ['QUESTION_ACTIVE', 'QUESTION_CLOSED'].includes(game.phase)) {
        if (game.phase === 'QUESTION_ACTIVE') await this.finalizeDrafts(game)
        await this.phase(gameId, 'ANSWER_REVEAL')
      } else if (action === 'next' && game.phase === 'ANSWER_REVEAL') {
        const questions = JSON.parse(game.questions) as Question[]
        if (questions[game.question_index].type !== 'poll') await this.phase(gameId, 'ROUND_LEADERBOARD')
        else if (game.question_index + 1 < questions.length) await this.intro(gameId, game.question_index + 1)
        else return this.finalize(game)
      }
      else if (action === 'next' && game.phase === 'ROUND_LEADERBOARD') {
        if (game.question_index + 1 < (JSON.parse(game.questions) as Question[]).length)
          await this.intro(gameId, game.question_index + 1)
        else return this.finalize(game)
      } else throw new Problem(409, 'This action is unavailable at the current stage.')
    })
    if (podium) {
      if (this.podiums.size >= podiumLimit) {
        const oldest = this.podiums.keys().next().value
        if (oldest !== undefined) this.podiums.delete(oldest)
      }
      this.podiums.set(gameId, podium)
    }
  }

  private async discardSubmissions(game: Game) {
    await this.db.run('DELETE FROM answer_drafts WHERE game_id=?', game.id)
    if (!game.retain_answers) await this.db.run('DELETE FROM answers WHERE game_id=?', game.id)
  }

  private async intro(gameId: string, index: number) {
    const game = required(await this.game(gameId))
    const question = (JSON.parse(game.questions) as Question[])[index]
    await this.db.run('INSERT INTO rounds(game_id,question_index,is_poll) VALUES (?,?,?)', gameId, index, Number(question.type === 'poll'))
    await this.db.run('UPDATE games SET question_index=?,locked=1,paused_ms=0,resumed_at=NULL WHERE id=?', index, gameId)
    const now = this.clock()
    await this.phase(gameId, 'QUESTION_INTRO', now, now + this.introMs)
  }

  async answer(gameId: string, raw: string, question: string, selected: string[], retry = false, update: DraftUpdate = {}) {
    return this.answerBatch(gameId, { ...update, digest: hash(raw), question, selected, received: this.clock(), retry })
  }

  private drafts(game: Game) {
    return this.db.all<DraftRow & { participant_id: string }>(
      'SELECT participant_id,revision,selected,elapsed FROM answer_drafts WHERE game_id=? AND question_index=?',
      game.id, game.question_index)
  }

  private async clearDrafts(game: Game) {
    if (game.answer_policy === 2) await this.db.run('DELETE FROM answer_drafts WHERE game_id=? AND question_index=?', game.id, game.question_index)
  }

  private async finalizeDrafts(game: Game) {
    if (game.answer_policy !== 2) return
    const question = questionForRanking((JSON.parse(game.questions) as Question[])[game.question_index], game.ranking_mode)
    const drafts = await this.drafts(game)
    const rows = drafts.flatMap((draft) => {
      const score = finalizeDraft(question, draft)
      return score ? [{ player: draft.participant_id, ...score }] : []
    })
    for (let start = 0; start < rows.length; start += 100) {
      const batch = rows.slice(start, start + 100)
      await this.db.run('INSERT INTO answers(game_id,participant_id,question_index,selected,correct,points,elapsed) VALUES ' +
        batch.map(() => '(?,?,?,?,?,?,?)').join(',') + ' ON CONFLICT(game_id,participant_id,question_index) DO NOTHING',
        ...batch.flatMap((answer) => [game.id, answer.player, game.question_index, JSON.stringify(answer.selected),
          Number(answer.correct), answer.points, answer.elapsed]))
    }
    if (drafts.length) await this.clearDrafts(game)
  }

  private async saveEditableAnswers(game: Game, byToken: Map<string, string>, requests: AnswerRequest[]): Promise<Outcome<AnswerResult>[]> {
    if (game.phase !== 'QUESTION_ACTIVE' || game.deadline === null || game.started === null || game.paused_at !== null)
      return requests.map(() => ({ error: new Problem(409, game.paused_at === null ? 'This question is closed.' : 'This question is paused.') }))
    const question = (JSON.parse(game.questions) as Question[])[game.question_index]
    const drafts = new Map((await this.drafts(game)).map((row) => [row.participant_id, row as DraftRow]))
    const changes = new Map<string, DraftRow>()
    const outcomes = requests.map((request): Outcome<AnswerResult> => {
      try {
        const player = byToken.get(request.digest)
        if (!player) throw new Problem(403, 'Your player session is unavailable.')
        if (request.received >= game.deadline! || request.received < (game.resumed_at ?? game.started!))
          throw new Problem(409, 'This question is closed.')
        if (question.id !== request.question || request.round !== game.question_index || !request.revision)
          throw new Problem(409, 'This question has changed.')
        const previous = drafts.get(player)
        const { row, receipt } = updateDraft(question, previous, request.revision, request.selected,
          Math.max(0, request.received - game.started! - game.paused_ms))
        if (row) {
          drafts.set(player, row)
          changes.set(player, row)
        }
        return { value: { receipt, readinessChanged: Boolean(row && (row.selected === '[]') !== (!previous || previous.selected === '[]')) } }
      } catch (error) {
        if (!(error instanceof Problem)) throw error
        return { error }
      }
    })
    await saveDraftBatch(this.db, 'answer_drafts', game.id, game.question_index, changes)
    return outcomes
  }

  private async answerMany(gameId: string, requests: AnswerRequest[]) {
    return this.db.transaction(async () => {
      const game = required(await this.game(gameId))
      const players = await this.db.all<{id:string;token_hash:string}>(
        `SELECT p.id,p.token_hash FROM participants p WHERE p.game_id=? AND p.removed=0 AND ${activeGamePlayer}`,gameId,Date.now())
      const byToken = new Map(players.map((p) => [p.token_hash, p.id]))
      if (game.answer_policy === 2) return this.saveEditableAnswers(game, byToken, requests)
      const recorded = game.phase === 'QUESTION_ACTIVE' || requests.some((request) => request.retry)
        ? await this.db.all<{ participant_id: string; selected: string }>(
            'SELECT participant_id,selected FROM answers WHERE game_id=? AND question_index=?', gameId, game.question_index,
          )
        : []
      const answered = new Map(recorded.map((a) => [a.participant_id, a.selected]))
      const question = (JSON.parse(game.questions) as Question[])[game.question_index]
      const added: Answer[] = []
      const outcomes: Outcome<AnswerResult>[] = []
      for (const request of requests) {
        try {
          const player = byToken.get(request.digest)
          if (!player) throw new Problem(403, 'Your player session is unavailable.')
          const selected = JSON.stringify(request.selected)
          if (request.retry && question?.id === request.question && answered.get(player) === selected) {
            outcomes.push({ value: undefined })
            continue
          }
          if (game.phase !== 'QUESTION_ACTIVE' || game.started === null || game.deadline === null || request.received >= game.deadline)
            throw new Problem(409, 'This question is closed.')
          if (question.id !== request.question) throw new Problem(409, 'This question has changed.')
          if (answered.has(player)) throw new Problem(409, 'Your answer is already locked.')
          // The ingress timestamp is collected before batching or waiting for SQL.
          const elapsed = Math.max(0, request.received - game.started)
          let result
          try { result = scoreAnswer(questionForRanking(question, game.ranking_mode), request.selected, elapsed) }
          catch (error) { throw new Problem(422, (error as Error).message) }
          added.push({
            participant_id: player, question_index: game.question_index,
            selected, correct: Number(result.correct), points: result.points, elapsed,
          })
          answered.set(player, selected)
          outcomes.push({ value: undefined })
        } catch (error) {
          if (!(error instanceof Problem)) throw error
          outcomes.push({ error })
        }
      }
      if (added.length) {
        await this.db.run(
          'INSERT INTO answers VALUES ' + added.map(() => '(?,?,?,?,?,?,?)').join(','),
          ...added.flatMap((a) => [gameId, a.participant_id, a.question_index, a.selected, a.correct, a.points, a.elapsed]),
        )
        if (answered.size >= players.length)
          await this.phase(gameId, 'QUESTION_CLOSED', null, this.clock() + 650)
      }
      return outcomes
    })
  }

  private rankAnswers(players: Participant[], rounds: Round[], history: Answer[], last: number, mode: RankingMode) {
    const skipped = new Set(rounds.filter((r) => r.skipped || r.is_poll).map((r) => r.question_index))
    const answers = history.filter((a) => a.question_index <= last && !skipped.has(a.question_index))
    const byPlayer = new Map<string, Answer[]>()
    for (const answer of answers) {
      if (!byPlayer.has(answer.participant_id)) byPlayer.set(answer.participant_id, [])
      byPlayer.get(answer.participant_id)!.push(answer)
    }
    const rank = (upto: number) => {
      const questions = rounds.filter((round) => round.question_index <= upto && !skipped.has(round.question_index)).length
      return rankSession(players.map((p) => {
        const eligible = (byPlayer.get(p.id) ?? []).filter((a) => a.question_index <= upto)
        const correct = eligible.filter((a) => a.correct)
        const streak = streakStats(eligible, upto, skipped)
        return {
          id: p.id,
          student: p.student_id ?? undefined,
          name: p.display_name,
          avatar: p.avatar,
          score: eligible.reduce((sum, a) => sum + a.points, 0),
          correct: correct.length,
          correctTime: correct.reduce((sum, a) => sum + a.elapsed, 0),
          answered: eligible.length,
          questions,
          streak: streak.current,
          longestStreak: streak.longest,
          latest: eligible.find((a) => a.question_index === upto)?.points ?? 0,
          rank: 0,
          movement: 0,
        }
      }), mode)
    }
    const current = rank(last)
    const previous = new Map(last > 0 ? rank(last - 1).map((p) => [p.id, p.rank]) : [])
    return current.map((p) => ({ ...p, movement: (previous.get(p.id) ?? p.rank) - p.rank }))
  }

  private async finalize(game: Game) {
    const players = await this.participants(game.id)
    const rounds = await this.db.all<Round>('SELECT question_index,skipped,is_poll FROM rounds WHERE game_id=?', game.id)
    const answers = await this.db.all<Answer>('SELECT * FROM answers WHERE game_id=? AND question_index<=?', game.id, game.question_index)
    const version = JSON.parse(game.questions) as Question[]
    const competitive = rounds.map((round) => ({ ...round, skipped: round.skipped || round.is_poll }))
    const questions = competitive.filter((round) => !round.skipped).length
    const rankings = version.every((question) => question.type === 'poll') ? [] : this.rankAnswers(players, rounds, answers, game.question_index, game.ranking_mode)
    const linked = new Set(players.filter((p) => p.student_id || p.linked_student_id).map((p) => p.id))
    if (game.student_host) {
      const accounts = await this.db.all<{ participant_id: string }>(
        'SELECT participant_id FROM student_live_players WHERE game_id=?', game.id)
      for (const { participant_id } of accounts) linked.add(participant_id)
    }
    const saved = rankings.map((row, index) => ({ row, index }))
      .filter(({ row }) => game.retain_answers || linked.has(row.id))
    for (let start = 0; start < saved.length; start += 100) {
      const batch = saved.slice(start, start + 100)
      await this.db.run(
        'INSERT INTO results(game_id,participant_id,score,correct,correct_time,answered,questions,rank,shared_rank) VALUES ' +
          batch.map(() => '(?,?,?,?,?,?,?,?,?)').join(','),
        ...batch.flatMap(({ row, index }) => [game.id, row.id, row.score, row.correct, row.correctTime, row.answered, questions,
          index + 1, game.ranking_mode === 'accuracy' ? row.rank : null]),
      )
    }
    const eligible = competitive.filter((r) => !r.skipped).map((r) => r.question_index).sort((a, b) => a - b)
    const rankAt = (index: number) => new Map(this.rankAnswers(players, rounds, answers, index, game.ranking_mode).map((r) => [r.id, r.rank]))
    const awards = buildAchievements(rankings, competitive, answers, version,
      rankAt(eligible[Math.floor(eligible.length / 2) - 1] ?? -1),
      rankAt(eligible.at(-2) ?? -1),
    )
    for (let start = 0; start < saved.length; start += 100) {
      const batch = saved.slice(start, start + 100)
      await this.db.run(
        'INSERT INTO session_achievements VALUES ' + batch.map(() => '(?,?,?,?)').join(','),
        ...batch.flatMap(({ row, index }) => [game.id, row.id, awards[index].version, JSON.stringify(awards[index])]),
      )
    }
    if (game.ranked && !game.student_host && !game.retain_answers) {
      const subjects = new Map(players.filter(player => !player.removed).map(player =>
        [player.id, player.student_id ?? player.linked_student_id]))
      const accepted = new Set(eligible)
      await recordMastery(this.db, 'classroom', game.id, answers.filter(answer => accepted.has(answer.question_index)).map(answer => ({
        student: subjects.get(answer.participant_id), question: version[answer.question_index], index: answer.question_index, correct: answer.correct, elapsed: answer.elapsed,
      })))
    }
    if (!game.retain_answers) await this.discardSubmissions(game)
    const now = this.clock()
    await this.db.run(
      `UPDATE games SET phase='FINAL_PODIUM',completed=?,updated=?,deadline=?,started=NULL,paused_at=NULL,invalidated=? WHERE id=?`,
      now,
      now,
      now + 7000,
      Number(questions === 0),
      game.id,
    )
    if (!game.retain_answers) return { rankings, awards, rankingMode: game.ranking_mode, expires: now + podiumLifetime }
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
    const players = await this.db.all<Participant & { login_allowed:number }>(
      `SELECT p.*,CASE WHEN ${activeGamePlayer} THEN 1 ELSE 0 END AS login_allowed
        FROM participants p WHERE p.game_id=? AND p.removed=0 ORDER BY p.joined,p.id`, Date.now(),game.id)
    const rounds = q
      ? await this.db.all<Round>('SELECT question_index,skipped,is_poll FROM rounds WHERE game_id=?', game.id)
      : []
    const finished = game.phase === 'FINAL_PODIUM' || game.phase === 'COMPLETED'
    const history = q && (!finished || game.retain_answers)
      ? await this.db.all<Answer>('SELECT * FROM answers WHERE game_id=? AND question_index<=?', game.id, game.question_index)
      : []
    const round = rounds.find((r) => r.question_index === game.question_index)
    const answers = history.filter((a) => a.question_index === game.question_index)
    const drafts = game.answer_policy === 2 && game.phase === 'QUESTION_ACTIVE' ? await this.drafts(game) : []
    let rankings = this.rankAnswers(players, rounds, history, showReveal ? game.question_index : game.question_index - 1, game.ranking_mode)
    const podium = finished ? this.podium(game.id) : undefined
    if (podium) rankings = podium.rankings
    else if (finished) {
      const frozen = await this.db.all<Pick<Ranking, 'id' | 'rank' | 'score' | 'correct' | 'correctTime' | 'answered' | 'questions'>>(
        `SELECT participant_id AS id,coalesce(shared_rank,rank) AS rank,score,correct,correct_time AS correctTime,answered,questions
         FROM results WHERE game_id=? ORDER BY results.rank`, game.id)
      const byId = new Map(rankings.map((entry) => [entry.id, entry]))
      rankings = frozen.flatMap((row) => {
        const entry = byId.get(row.id)
        return entry ? [{ ...entry, ...row }] : []
      })
    }
    return { questions, q, visible, showReveal, showRank, players, round, rounds, history, answers, drafts, rankings }
  }

  async state(game: Game, viewer: Player, connected: Set<string>, joinOrigin?: string) {
    const build = this.roomViews(game, connected, await this.snapshot(game))
    return build(viewer, joinOrigin)
  }

  roomViews(game: Game, connected: Set<string>, snapshot: Awaited<ReturnType<GameEngine['snapshot']>>) {
    const { questions, q, visible, showReveal, showRank, players, round, rounds, history, answers, drafts, rankings } = snapshot
    const counts = Object.fromEntries(q?.answers.map((a) => [a.id, 0]) ?? [])
    if (showReveal && !round?.skipped && !q?.interaction) {
      for (const a of answers)
        for (const selected of JSON.parse(a.selected) as string[]) counts[selected]++
    }
    const levelProgress = game.game_mode === 'level' && q ? ['easy','medium','hard'].map((stage) => ({
      difficulty: stage, total: questions.filter((question) => question.difficulty === stage).length,
      completed: questions.slice(0, game.question_index + Number(showReveal)).filter((question) => question.difficulty === stage).length,
      current: q.difficulty === stage,
    })).filter((stage) => stage.total > 0) : undefined
    const neural = new Map<string, number[]>()
    if (game.game_mode === 'neural') {
      const skipped = new Set(rounds.filter((item) => item.skipped || item.is_poll).map((item) => item.question_index))
      for (const answer of history) {
        if (!answer.correct || skipped.has(answer.question_index) || (!showReveal && answer.question_index === game.question_index)) continue
        const active = neural.get(answer.participant_id) ?? []
        active.push(answer.question_index)
        neural.set(answer.participant_id, active)
      }
    }
    const safeRank = ({ student: _student, ...entry }: Ranking) => entry
    const state: GameState = {
      arenaTheme: game.arena_theme,
      gameMode: game.game_mode,
      rankingMode: game.ranking_mode,
      levelProgress,
      monitoring: game.monitoring,
      fullscreenMonitoring: Boolean(game.fullscreen_monitoring),
      pollOnly: questions.every((question) => question.type === 'poll'),
      id: game.id,
      title: game.title,
      course: game.course,
      group: game.group_name,
      groupId: game.group_id,
      assignmentId: game.assignment_id,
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
      answerPolicy: game.answer_policy,
      integrityPolicy: game.integrity_policy,
      pausedAt: game.paused_at ?? undefined,
      reveal:
        showReveal && q
          ? {
              correct: round?.skipped || q.type === 'poll' ? [] : q.answers.filter((a) => a.correct).map((a) => a.id),
              counts,
              explanation: round?.skipped ? '' : q.explanation,
              interaction: round?.skipped ? undefined : q.interaction,
              skipped: Boolean(round?.skipped),
            }
          : undefined,
    }
    if (q && visible) state.question = publicQuestion(questionForRanking(q, game.ranking_mode))
    const scores = showRank ? rankings.map(safeRank) : undefined
    const top3 = scores?.filter((entry) => entry.rank <= 3)
    const playersById = new Map(players.map((p) => [p.id, p]))
    const answersById = new Map(answers.map((a) => [a.participant_id, a]))
    const draftsById = new Map(drafts.map((draft) => [draft.participant_id, draft]))
    const saved = drafts.filter((draft) => draft.selected !== '[]').length
    const rankById = new Map(rankings.map((r) => [r.id, r]))
    const mediaForHost = (value: string | null | undefined) =>
      game.student_host && value?.startsWith('/media/') ? value + '?studentLive=' + game.id : value
    const hostQuestion = q && visible && game.student_host ? publicQuestion(questionForRanking(q, game.ranking_mode), mediaForHost) : state.question
    let hostReveal = state.reveal
    if (game.student_host && hostReveal?.interaction?.kind === 'match') {
      const { left, right } = hostReveal.interaction
      const scope = (item: typeof left[number]) => ({ ...item, image: mediaForHost(item.image) })
      const interaction = { ...hostReveal.interaction, left: left.map(scope), right: right.map(scope) }
      hostReveal = { ...hostReveal, interaction }
    }
    return (viewer: Player, joinOrigin?: string): GameState => {
      if (viewer.role === 'host') return { ...state, question: hostQuestion, reveal: hostReveal, saved, pin: game.pin, joinOrigin, guestAccess: guestPermitted(game), rankings: scores }
      const me = playersById.get(viewer.id)
      const ownAnswer = answersById.get(viewer.id)
      const ownRank = rankById.get(viewer.id)
      const draft = draftsById.get(viewer.id)
      return {
        ...state,
        rankings: top3,
        question: state.question ? playerQuestion(state.question, game.id, viewer.id) : undefined,
        me: me ? {
          id: me.id,
          name: me.display_name,
          avatar: me.avatar,
          member: Boolean(me.student_id),
          score: ownRank?.score ?? 0,
          rank: showReveal || game.question_index > 0 ? ownRank?.rank : undefined,
          correctCount: showReveal ? ownRank?.correct : undefined,
          questions: showReveal ? ownRank?.questions : undefined,
          streak: ownRank?.streak ?? 0,
          longestStreak: ownRank?.longestStreak ?? 0,
          neuralNodes: game.game_mode === 'neural' ? neural.get(viewer.id) ?? [] : undefined,
          selected: ownAnswer ? JSON.parse(ownAnswer.selected) as string[] : undefined,
          draft: draft ? { revision: draft.revision, selected: selectedDraft(draft) } : undefined,
          partial: game.answer_policy === 2 && showReveal && q && !round?.skipped ? partialDetails(q, ownAnswer) : undefined,
          correct: showReveal && !round?.skipped && q?.type !== 'poll' && ownAnswer ? Boolean(ownAnswer.correct) : undefined,
          latest: showReveal ? ownRank?.latest : undefined,
        } : undefined,
      }
    }
  }
}
