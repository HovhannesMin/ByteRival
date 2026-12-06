import { finalizeDraft, partialDetails, selectedDraft, updateDraft, type DraftRow } from './answer-drafts'
import type { AnswerReceipt, DraftUpdate } from '../shared/answer-policy'
import { playerQuestion, publicQuestion } from './answer-order'
import { hash, id, Problem, required, token, type DB } from './db'
import { questionAssets, quizIssue, quizSchema, scoreAnswer, type Question } from '../shared/model'
import { guestDifficulties, type GuestCatalog, type GuestDifficulty, type GuestQuiz, type GuestReview, type GuestState } from '../shared/guest'
import { lightningTimes, type PracticeMode } from '../shared/practice'
import { practiceCompatibility, practiceProgress, practicePerformance, selectPracticeQuestions } from './practice'
import { freezeQuizVersion, publicationJoins, publishedCourse, publishedDescription, publishedQuestions, publishedTitle } from './quiz-publication'

const minute = 60_000
const pageSize = 12
export const guestSessionMs = 120 * minute
export const guestCookie = 'qa_guest'
const idleMs = 20 * minute
const resultMs = 15 * minute
const maxQuestions = 60
const maxQuizBytes = 192 * 1024
const snapshot = `FROM guest_quiz_permissions gp JOIN quizzes q ON q.id=gp.quiz_id ${publicationJoins}
  JOIN courses c ON c.id=${publishedCourse} JOIN quiz_versions v ON v.id=gp.version_id AND v.quiz_id=q.id
  WHERE q.status='published' AND q.owner=c.owner AND c.archived=0
  AND ${publishedTitle}=v.title AND ${publishedQuestions}=v.questions AND ${publishedDescription}=gp.description`
const questionSet = (raw: string) => quizSchema.shape.questions.parse(JSON.parse(raw))
const escaped = (value: string) => value.replace(/[!%_]/g, '!$&')
type Row = {
  quiz_id: string; title: string; description: string; topics: string; difficulties: string; modes: string
  question_count: number; estimated_seconds: number
}
const catalogCard = (row: Row): GuestQuiz => ({
  id: row.quiz_id, title: row.title, description: row.description, topics: JSON.parse(row.topics),
  difficulties: JSON.parse(row.difficulties), modes: JSON.parse(row.modes),
  questions: row.question_count, seconds: row.estimated_seconds,
})

export async function setGuestPermission(db: DB, owner: string, quiz: string, enabled: boolean) {
  await db.transaction(async () => {
    const row = required(await db.one<{ title: string; description: string; questions: string; status: string; archived: number }>(
      `SELECT ${publishedTitle} AS title,${publishedDescription} AS description,${publishedQuestions} AS questions,q.status,c.archived
        FROM quizzes q ${publicationJoins} JOIN courses c ON c.id=${publishedCourse}
        WHERE q.id=? AND q.owner=? AND c.owner=?`, quiz, owner, owner))
    if (!enabled) {
      await db.run('DELETE FROM guest_quiz_permissions WHERE quiz_id=?', quiz)
      return
    }
    if (row.status !== 'published' || row.archived) throw new Problem(409, 'Choose an active published quiz.')
    const questions = questionSet(row.questions)
    const issue = quizIssue({ questions })
    if (issue) throw new Problem(422, issue)
    if (questions.length > maxQuestions || Buffer.byteLength(row.questions) > maxQuizBytes)
      throw new Problem(422, 'Guest quizzes can have up to 60 questions and 192 KB of quiz content.')
    const version = await freezeQuizVersion(db, { id: quiz, title: row.title, questions: row.questions })
    const topics = [...new Set(questions.flatMap((q) => q.topic ? [q.topic] : []))].sort()
    const difficulties = guestDifficulties.filter((level) => questions.some((q) => (q.difficulty ?? 'unspecified') === level))
    await db.run(`INSERT INTO guest_quiz_permissions VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(quiz_id) DO UPDATE SET version_id=excluded.version_id,description=excluded.description,
      topics=excluded.topics,difficulties=excluded.difficulties,modes=excluded.modes,question_count=excluded.question_count,
      estimated_seconds=excluded.estimated_seconds`, quiz, version, row.description, JSON.stringify(topics),
    JSON.stringify(difficulties), JSON.stringify(practiceCompatibility(questions)), questions.length,
    questions.reduce((seconds, q) => seconds + q.seconds, 0))
  })
}
export async function guestPermissionList(db: DB, owner: string) {
  return (await db.all<{ quiz_id: string }>(`SELECT gp.quiz_id ${snapshot} AND q.owner=?`, owner)).map((row) => row.quiz_id)
}

type Settings = { quiz: string; mode: PracticeMode; seconds?: number }
type SoloAnswer = ReturnType<typeof scoreAnswer> & { selected: string[]; elapsed: number }
type Run = Settings & {
  id: string; title: string; version: string; owner: string; questions: Question[]; index: number
  started: number; deadline: number | null; phase: GuestState['phase']; expires: number
  answers: Map<number, SoloAnswer>; answerPolicy: 1 | 2; draft?: DraftRow
}
type Session = {
  expires: number; run?: Run; busy: boolean; joins: Map<string, string>; joining: boolean
  calls: number; window: number
}

export class GuestPractice {
  private readonly sessions = new Map<string, Session>()
  private readonly sweepTimer: ReturnType<typeof setInterval>
  constructor(private readonly db: DB, private readonly clock = Date.now,
    private readonly limits = { sessions: 180, active: 60 }, private readonly editableAnswers = true) {
    this.sweepTimer = setInterval(() => this.sweep(), minute).unref()
  }
  close() {
    clearInterval(this.sweepTimer)
    this.sessions.clear()
  }
  sweep() {
    const now = this.clock()
    for (const [digest, session] of this.sessions) {
      if (session.expires <= now) this.sessions.delete(digest)
      else if (session.run && session.run.expires <= now) session.run = undefined
    }
  }
  private find(raw?: string) {
    if (!raw || !/^[A-Za-z0-9_-]{43}$/.test(raw)) return
    const session = this.sessions.get(hash(raw))
    return session && session.expires > this.clock() ? session : undefined
  }
  open(previous?: string) {
    if (previous && this.find(previous)) return { raw: previous, created: false }
    this.sweep()
    if (this.sessions.size >= this.limits.sessions) throw new Problem(429, 'Guest Mode is busy. Try again shortly.')
    const raw = token()
    this.sessions.set(hash(raw), { expires: this.clock() + guestSessionMs, busy: false, joins: new Map(), joining: false, calls: 0, window: this.clock() })
    return { raw, created: true }
  }
  authenticated(raw?: string) { return Boolean(this.find(raw)) }
  end(raw?: string) { if (raw) this.sessions.delete(hash(raw)) }
  private require(raw?: string) {
    const session = this.find(raw)
    if (!session) throw new Problem(401, 'Your guest session ended. Enter Guest Mode again.')
    return session
  }
  throttle(raw?: string, editing = false) {
    const session = this.require(raw)
    const now = this.clock()
    if (now - session.window >= minute) { session.window = now; session.calls = 0 }
    if (++session.calls > (editing ? 720 : 120)) throw new Problem(429, 'Too many guest requests. Try again shortly.')
  }
  roomToken(raw: string | undefined, room: string) { return this.find(raw)?.joins.get(room) }
  roomEntries(raw?: string) { return this.find(raw)?.joins.entries() ?? [] }
  async join<T extends { gameId: string; raw: string }>(raw: string | undefined, action: (getToken: (room: string) => string | undefined) => Promise<T>) {
    const session = this.require(raw)
    if (session.joining) throw new Problem(409, 'Your room connection is already starting.')
    session.joining = true
    try {
      const result = await action((room) => session.joins.get(room))
      if (this.find(raw) !== session) throw new Problem(401, 'Your guest session ended. Enter Guest Mode again.')
      session.joins.delete(result.gameId)
      session.joins.set(result.gameId, result.raw)
      if (session.joins.size > 3) session.joins.delete(session.joins.keys().next().value!)
      return result.gameId
    } finally { session.joining = false }
  }
  async catalog(raw: string | undefined, filters: { search?: string; topic?: string; difficulty?: GuestDifficulty; page: number }): Promise<GuestCatalog> {
    this.require(raw)
    const terms: string[] = []
    const params: string[] = []
    if (filters.search) {
      terms.push("(lower(v.title) LIKE lower(?) ESCAPE '!' OR lower(gp.description) LIKE lower(?) ESCAPE '!')")
      const term = '%' + escaped(filters.search) + '%'
      params.push(term, term)
    }
    if (filters.topic) { terms.push("gp.topics LIKE ? ESCAPE '!'"); params.push('%' + escaped(JSON.stringify(filters.topic)) + '%') }
    if (filters.difficulty) { terms.push("gp.difficulties LIKE ? ESCAPE '!'"); params.push('%"' + filters.difficulty + '"%') }
    const queryFilters = terms.length ? ' AND ' + terms.join(' AND ') : ''
    const rows = await this.db.all<Row>(`SELECT gp.*,v.title ${snapshot}${queryFilters}
      ORDER BY v.title,gp.quiz_id LIMIT ? OFFSET ?`, ...params, pageSize + 1, (filters.page - 1) * pageSize)
    const topics = (await this.db.all<{ topics: string }>(`SELECT DISTINCT gp.topics ${snapshot} LIMIT 150`))
      .flatMap((row) => JSON.parse(row.topics) as string[])
    return { quizzes: rows.slice(0, pageSize).map(catalogCard), topics: [...new Set(topics)].sort().slice(0, 100), more: rows.length > pageSize }
  }
  async quiz(raw: string | undefined, quiz: string) {
    this.require(raw)
    return catalogCard(required(await this.db.one<Row>(`SELECT gp.*,v.title ${snapshot} AND gp.quiz_id=?`, quiz), 'This quiz is unavailable for guests.'))
  }
  async start(raw: string | undefined, settings: Settings): Promise<GuestState> {
    const session = this.require(raw)
    this.sweep()
    if (session.busy) throw new Problem(409, 'A practice quiz is already starting.')
    const active = [...this.sessions.values()].filter((entry) => entry !== session && (entry.busy || (entry.run && entry.run.phase !== 'completed'))).length
    if (active >= this.limits.active) throw new Problem(429, 'Guest practice is busy. Try again shortly.')
    if (settings.seconds !== undefined && (settings.mode !== 'lightning' || !lightningTimes.some((value) => value === settings.seconds)))
      throw new Problem(422, 'Choose an available Lightning Round timer.')
    session.busy = true
    try {
      const row = required(await this.db.one<{ title: string; version_id: string; questions: string; owner: string }>(
        `SELECT v.title,gp.version_id,v.questions,q.owner ${snapshot} AND gp.quiz_id=?`, settings.quiz), 'This quiz is unavailable for guests.')
      if (this.find(raw) !== session) throw new Problem(401, 'Your guest session ended. Enter Guest Mode again.')
      const questions = selectPracticeQuestions(questionSet(row.questions), settings.mode)
      const seconds = settings.mode === 'lightning' ? settings.seconds ?? 10 : undefined
      const now = this.clock()
      const run: Run = { ...settings, seconds, id: id(), version: row.version_id, owner: row.owner, title: row.title, questions,
        index: 0, started: now, deadline: now + (seconds ?? questions[0].seconds) * 1_000,
        phase: 'question', expires: now + idleMs, answers: new Map(), answerPolicy: this.editableAnswers ? 2 : 1 }
      session.run = run
      return this.view(run)
    } finally { session.busy = false }
  }
  private async authorize(raw: string | undefined, room: string) {
    const session = this.require(raw)
    const run = session.run
    if (!run || run.id !== room || run.expires <= this.clock()) throw new Problem(404, 'This guest practice session is unavailable.')
    if (!await this.db.one(`SELECT 1 ${snapshot} AND gp.quiz_id=? AND gp.version_id=?`, run.quiz, run.version))
      throw new Problem(404, 'This quiz is no longer available for guests.')
    if (this.find(raw) !== session || session.run !== run || run.expires <= this.clock())
      throw new Problem(404, 'This guest practice session is unavailable.')
    return run
  }
  private visiblePhase(run: Run) {
    if (run.phase !== 'question' || this.clock() < run.deadline!) return run.phase
    if (run.answerPolicy === 2) {
      const answer = run.draft && finalizeDraft(run.questions[run.index], run.draft)
      if (answer) run.answers.set(run.index, answer)
      run.draft = undefined
      run.phase = 'reveal'
      run.deadline = null
    }
    return 'reveal'
  }
  async advance() {
    const now = this.clock()
    const due = [...this.sessions.values()].filter(({ run, expires }) =>
      expires > now && run?.answerPolicy === 2 && run.phase === 'question' && run.expires > now && run.deadline! <= now)
    if (due.length) await this.db.exclusive(async () => {
      for (const { run } of due) if (run) this.visiblePhase(run)
    })
  }
  async state(raw: string | undefined, room: string) {
    return this.db.exclusive(async () => this.view(await this.authorize(raw, room)))
  }
  async answer(raw: string | undefined, room: string, question: string, selected: string[], update?: DraftUpdate,
    received = this.clock()): Promise<GuestState | AnswerReceipt> {
    return this.db.exclusive(async () => {
      const run = await this.authorize(raw, room)
      const q = run.questions[run.index]
      if (run.answerPolicy === 2) {
        if (q.id !== question || update?.round !== run.index || !update.revision)
          throw new Problem(409, 'This practice question has changed.')
        if (run.phase !== 'question' || received >= run.deadline! || received < run.started)
          throw new Problem(409, 'This practice question is closed.')
        const { row, receipt } = updateDraft(q, run.draft, update.revision, selected, received - run.started)
        if (row) run.draft = row
        run.expires = this.clock() + idleMs
        return receipt
      }
      return this.legacyAnswer(run, q, question, selected, received)
    })
  }
  private legacyAnswer(run: Run, q: Question, question: string, selected: string[], received: number) {
    if (q.id !== question) throw new Problem(409, 'This practice question has changed.')
    const prior = run.answers.get(run.index)
    if (prior) {
      if (JSON.stringify(prior.selected) === JSON.stringify(selected)) return this.view(run)
      throw new Problem(409, 'Your answer is already locked.')
    }
    if (run.phase !== 'question' || received >= run.deadline! || received < run.started)
      throw new Problem(409, 'This practice question is closed.')
    const elapsed = received - run.started
    try { run.answers.set(run.index, { selected, elapsed, ...scoreAnswer(q, selected, elapsed) }) }
    catch (error) { throw new Problem(422, (error as Error).message) }
    run.phase = 'reveal'
    run.deadline = null
    run.expires = this.clock() + idleMs
    return this.view(run)
  }
  async next(raw: string | undefined, room: string, index: number) {
    return this.db.exclusive(async () => this.advanceRun(await this.authorize(raw, room), index))
  }
  private advanceRun(run: Run, index: number) {
    if (index < run.index || run.phase === 'completed') return this.view(run)
    if (index !== run.index || this.visiblePhase(run) !== 'reveal') throw new Problem(409, 'Finish the current question first.')
    const now = this.clock()
    if (run.index + 1 === run.questions.length) {
      run.phase = 'completed'
      run.expires = now + resultMs
    } else {
      run.index++
      run.draft = undefined
      run.started = now
      run.phase = 'question'
      run.deadline = now + (run.seconds ?? run.questions[run.index].seconds) * 1_000
      run.expires = now + idleMs
    }
    return this.view(run)
  }
  private reveal(q: Question, answer?: SoloAnswer) {
    return { correct: q.type === 'poll' ? [] : q.answers.filter((a) => a.correct).map((a) => a.id),
      explanation: q.explanation, interaction: q.interaction, yourCorrect: q.type !== 'poll' && answer ? answer.correct : undefined }
  }
  private view(run: Run): GuestState {
    const phase = this.visiblePhase(run)
    const q = phase !== 'completed' ? run.questions[run.index] : undefined
    const answer = run.answers.get(run.index)
    const last = run.index - Number(phase === 'question')
    const progress = run.mode === 'level' ? practiceProgress(run.questions, run.index, phase) : undefined
    const { score, correct, questions, streak, currentStreak, nodes } = practicePerformance(run.questions, run.answers, last, run.mode)
    const answered = run.questions.slice(0, last + 1).filter((question, index) => question.type !== 'poll' && run.answers.has(index)).length
    const partial = run.answerPolicy === 2
      ? [...run.answers.values()].filter((answer) => answer.points > 0 && !answer.correct).length : 0
    const draft = phase === 'question' && run.draft
    return { id: run.id, quiz: run.quiz, title: run.title, mode: run.mode, seconds: run.seconds,
      answerPolicy: run.answerPolicy, draft: draft ? { revision: draft.revision, selected: selectedDraft(draft) } : undefined,
      phase, index: run.index, total: run.questions.length, serverTime: this.clock(), deadline: phase === 'question' ? run.deadline : null,
      question: q && playerQuestion(publicQuestion(q), run.id, run.id), selected: q && answer?.selected, progress,
      reveal: q && phase === 'reveal' ? { ...this.reveal(q, answer),
        partial: run.answerPolicy === 2 && answer ? partialDetails(q, answer) : undefined } : undefined,
      metrics: { points: score, correct, partial, incorrect: answered - correct - partial, unanswered: questions - answered,
        accuracy: questions ? Math.round(correct * 100 / questions) : null, streak, currentStreak, nodes } }
  }
  async review(raw: string | undefined, room: string): Promise<GuestReview[]> {
    const run = await this.authorize(raw, room)
    if (run.phase !== 'completed') throw new Problem(403, 'Finish the quiz to review your answers.')
    return run.questions.map((q, index) => {
      const answer = run.answers.get(index)
      const { yourCorrect, ...reveal } = this.reveal(q, answer)
      return { question: playerQuestion(publicQuestion(q), run.id, run.id), selected: answer?.selected ?? [], ...reveal, solved: yourCorrect }
    })
  }
  async permitsMedia(raw: string | undefined, reference: string, owner: string, room: string) {
    try {
      const run = await this.authorize(raw, room)
      return run.owner === owner && run.questions.slice(0, run.index + 1).some((q) => questionAssets(q).includes(reference))
    } catch (error) {
      if (error instanceof Problem) return false
      throw error
    }
  }
}
