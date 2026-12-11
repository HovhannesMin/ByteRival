import { recordMastery } from './learning-analytics'
import { randomInt } from 'node:crypto'
import { playerQuestion, publicQuestion } from './answer-order'
import { allowNewRooms, controlSettings } from './control-policy'
import { hash, id, Problem, required, type DB } from './db'
import { scoreAnswer, quizIssue, quizSchema, questionAssets, type Question } from '../shared/model'
import { lightningTimes, type PracticeKind, type PracticeMode, type PracticeQuiz, type PracticeStanding, type PracticeState } from '../shared/practice'
import { ownedPersonalQuiz, requireVerifiedStudent } from './personal-quizzes'
import { learnerOwner, provisionPublicPractice, publicPracticeGroup } from './learner-registration'
import { requireStudentSession, studentSession, type StudentAccount } from './student-auth'
import type { AnswerInput, AnswerReceipt, DraftUpdate } from '../shared/answer-policy'
import { finalizeDraft, partialDetails, saveDraftBatch, selectedDraft, updateDraft, type DraftRow } from './answer-drafts'
import { roomBatch, type Outcome } from './room-batch'
import { freezeQuizVersion, publicationJoins, publishedCourse, publishedQuestions, publishedTitle } from './quiz-publication'

const lifetime = 2 * 60 * 60_000
const levels = ['easy', 'medium', 'hard']
const active = "('lobby','question','reveal')"
type Room = {
  id: string; group_id: string; version_id: string; host_id: string; pin: string | null
  kind: PracticeKind; mode: PracticeMode; seconds: number | null; phase: PracticeState['phase']
  round_index: number; question_ids: string; created: number; started: number | null
  deadline: number | null; expires: number; quiz_id: string; title: string
  questions: string; group_name: string; owner: string; granted_version: string; answer_policy: 1 | 2; retain_answers: 0 | 1; personal_quiz: string | null
}
type Grant = {
  quiz_id: string; group_id: string; version_id: string; title: string; questions: string
  group_name: string; course: string; solo: number; multiplayer: number
}
type Player = { student_id: string; name: string; avatar: number }
type Answer = { student_id: string; round_index: number; selected: string; correct: number; points: number; elapsed: number }
type PracticeDraftRequest = AnswerInput & { received: number } & ({ user: StudentAccount; raw?: never } | { raw: string; user?: never })
type NewRoom = { quiz: string; group: string; kind: PracticeKind; mode: PracticeMode; seconds?: number; topic?: string; retry?: string }
const grantQuery = `SELECT p.*,v.title,v.questions,g.name AS group_name,c.title AS course FROM practice_permissions p
 JOIN quiz_versions v ON v.id=p.version_id AND v.quiz_id=p.quiz_id JOIN quizzes q ON q.id=p.quiz_id ${publicationJoins}
 JOIN groups g ON g.id=p.group_id AND ${publishedCourse}=g.course_id JOIN courses c ON c.id=g.course_id
 JOIN memberships m ON m.group_id=g.id JOIN students s ON s.id=m.student_id AND s.owner=c.owner
 WHERE (m.student_id=? OR EXISTS (SELECT 1 FROM student_account_links l WHERE l.student_id=m.student_id AND l.account_id=? AND l.owner=c.owner))
 AND s.archived=0 AND m.archived=0 AND g.archived=0 AND c.archived=0 AND q.status='published'
 AND q.owner=c.owner AND ${publishedTitle}=v.title AND ${publishedQuestions}=v.questions`
const publicGrant = `SELECT q.id AS quiz_id,CAST(? AS TEXT) AS group_id,v.id AS version_id,v.title,v.questions,
 'Independent practice' AS group_name,c.title AS course,1 AS solo,0 AS multiplayer
 FROM public_practice_permissions pp JOIN quizzes q ON q.id=pp.quiz_id ${publicationJoins} JOIN courses c ON c.id=${publishedCourse}
 JOIN quiz_versions v ON v.id=pp.version_id AND v.quiz_id=q.id
 WHERE q.status='published' AND c.archived=0 AND q.owner=c.owner AND ${publishedTitle}=v.title AND ${publishedQuestions}=v.questions`
const roomQuery = `SELECT r.*,v.quiz_id,v.title,v.questions,g.name AS group_name,q.owner,pq.quiz_id AS personal_quiz,
 CASE WHEN pq.quiz_id IS NOT NULL THEN v.id ELSE coalesce(p.version_id,pp.version_id) END AS granted_version
 FROM practice_rooms r JOIN quiz_versions v ON v.id=r.version_id JOIN quizzes q ON q.id=v.quiz_id ${publicationJoins}
 JOIN groups g ON g.id=r.group_id JOIN courses c ON c.id=${publishedCourse}
 LEFT JOIN personal_quizzes pq ON pq.quiz_id=q.id AND pq.student_id=r.host_id
 LEFT JOIN practice_permissions p ON p.group_id=g.id AND p.quiz_id=q.id
 LEFT JOIN public_practice_permissions pp ON pp.quiz_id=q.id AND g.id=?
 WHERE q.owner=c.owner AND g.archived=0 AND c.archived=0 AND (
 (pq.quiz_id IS NOT NULL AND q.status='draft' AND q.owner=? AND g.id=? AND (r.kind='private' OR r.host_id=?)
  AND EXISTS (SELECT 1 FROM student_accounts a WHERE a.student_id=? AND a.verified_at IS NOT NULL)) OR
 (q.status='published' AND ((pp.version_id IS NOT NULL AND r.kind='solo' AND r.host_id=?) OR
  (g.course_id=${publishedCourse} AND ((r.kind='solo' AND p.solo=1) OR (r.kind='private' AND p.multiplayer=1)) AND
   EXISTS (SELECT 1 FROM memberships m JOIN students s ON s.id=m.student_id AND s.owner=c.owner
      WHERE m.group_id=g.id AND m.archived=0 AND s.archived=0 AND (m.student_id=? OR EXISTS (
        SELECT 1 FROM student_account_links l WHERE l.student_id=m.student_id AND l.account_id=? AND l.owner=c.owner)))))))`
const questionsOf = (raw: string) => quizSchema.shape.questions.parse(JSON.parse(raw))
const lightningCompatible = (q: Question) =>
  ['single', 'boolean', 'poll'].includes(q.type) && !q.code && q.text.length <= 140
  && q.answers.every((a) => a.text.length <= 65) && !questionAssets(q).some(Boolean)
const difficulty = (q: Question) => q.difficulty ?? 'unspecified'
export function practiceCompatibility(questions: Question[]): PracticeQuiz['modes'] {
  return {
    classic: questions.length ? null : 'No questions are available.',
    lightning: questions.some(lightningCompatible) ? null : 'Needs short single-choice, true/false, or poll questions without media.',
    level: questions.some((q) => q.type !== 'poll') && questions.every((q) => q.type === 'poll' || levels.includes(difficulty(q)))
      ? null : 'Set the difficulty of every scored question to use this mode.',
    neural: questions.some((q) => q.type !== 'poll') ? null : 'Needs at least one scored question.',
  }
}
export function selectPracticeQuestions(questions: Question[], mode: PracticeMode) {
  const unavailable = practiceCompatibility(questions)[mode]
  if (unavailable) throw new Problem(422, unavailable)
  if (mode === 'lightning') return questions.filter(lightningCompatible)
  if (mode === 'level') return questions.filter((q) => q.type !== 'poll')
    .sort((a, b) => levels.indexOf(difficulty(a)) - levels.indexOf(difficulty(b)))
  if (mode === 'neural') return questions.filter((q) => q.type !== 'poll')
  return questions
}
export function practicePerformance(questions: Question[], records: ReadonlyMap<number, Pick<Answer, 'points' | 'elapsed'> & { correct: number | boolean }> | undefined, last: number, mode: PracticeMode) {
  let correct = 0, score = 0, questionsCount = 0, streak = 0, longest = 0, time = 0
  const nodes: number[] = []
  const stages = levels.map((key) => ({ difficulty: key, total: 0, correct: 0 }))
  for (let i = 0; i <= last; i++) {
    const question = questions[i]
    if (question.type === 'poll') continue
    questionsCount++
    const answer = records?.get(i)
    const stage = stages.find((entry) => entry.difficulty === difficulty(question))
    if (stage) stage.total++
    if (answer) score += answer.points
    if (answer?.correct) {
      if (stage) stage.correct++
      correct++
      time += answer.elapsed
      longest = Math.max(longest, ++streak)
      if (mode === 'neural') nodes.push(i)
    } else streak = 0
  }
  return { correct, score, questions: questionsCount, streak: longest, currentStreak: streak, nodes,
    stages: stages.filter((stage) => stage.total > 0), time }
}

export function practiceProgress(questions: Question[], index: number, phase: PracticeState['phase']) {
  return levels.map((stage) => ({
    difficulty: stage,
    total: questions.filter((question) => difficulty(question) === stage).length,
    completed: questions.slice(0, index + Number(phase !== 'question')).filter((question) => difficulty(question) === stage).length,
    current: phase !== 'completed' && difficulty(questions[index]) === stage,
  })).filter((stage) => stage.total > 0)
}

export async function setPracticePermission(db: DB, owner: string, quiz: string, group: string, solo: boolean, multiplayer: boolean) {
  await db.transaction(async () => {
    const row = required(await db.one<{ title: string; questions: string; status: string; archived: number; closed: number }>(
      `SELECT ${publishedTitle} AS title,${publishedQuestions} AS questions,q.status,g.archived,c.archived AS closed FROM quizzes q ${publicationJoins}
      JOIN courses c ON c.id=${publishedCourse} JOIN groups g ON g.course_id=c.id WHERE q.owner=? AND c.owner=? AND q.id=? AND g.id=?`,
      owner, owner, quiz, group))
    if (!solo && !multiplayer) {
      await db.run('DELETE FROM practice_permissions WHERE quiz_id=? AND group_id=?', quiz, group)
      return
    }
    if (row.status !== 'published' || row.archived || row.closed) throw new Problem(409, 'Choose a published quiz and an active group.')
    const issue = quizIssue({ questions: questionsOf(row.questions) })
    if (issue) throw new Problem(422, issue)
    const version = await freezeQuizVersion(db, { id: quiz, title: row.title, questions: row.questions })
    await db.run(`INSERT INTO practice_permissions VALUES (?,?,?,?,?) ON CONFLICT(quiz_id,group_id)
      DO UPDATE SET version_id=excluded.version_id,solo=excluded.solo,multiplayer=excluded.multiplayer`,
      quiz, group, version, Number(solo), Number(multiplayer))
  })
}
export async function setPublicPracticePermission(db: DB, owner: string, quiz: string, enabled: boolean) {
  await db.transaction(async () => {
    const row = required(await db.one<{ title: string; questions: string; status: string; archived: number }>(
      `SELECT ${publishedTitle} AS title,${publishedQuestions} AS questions,q.status,c.archived FROM quizzes q ${publicationJoins} JOIN courses c ON c.id=${publishedCourse}
        WHERE q.id=? AND q.owner=? AND c.owner=?`, quiz, owner, owner))
    if (!enabled) {
      await db.run('DELETE FROM public_practice_permissions WHERE quiz_id=?', quiz)
      return
    }
    if (row.status !== 'published' || row.archived) throw new Problem(409, 'Choose an active published quiz.')
    const issue = quizIssue({ questions: questionsOf(row.questions) })
    if (issue) throw new Problem(422, issue)
    await provisionPublicPractice(db)
    const version = await freezeQuizVersion(db, { id: quiz, title: row.title, questions: row.questions })
    await db.run(`INSERT INTO public_practice_permissions VALUES (?,?)
      ON CONFLICT(quiz_id) DO UPDATE SET version_id=excluded.version_id`, quiz, version)
  })
}
export async function discardPracticeSubmissions(db: DB, room: string) {
  await db.run('DELETE FROM practice_answer_drafts WHERE room_id=?', room)
  await db.run(`DELETE FROM practice_answers WHERE room_id=? AND EXISTS
    (SELECT 1 FROM practice_rooms WHERE id=? AND retain_answers=0)`, room, room)
}

export class Practice {
  private readonly draftBatch: ReturnType<typeof roomBatch<PracticeDraftRequest, AnswerReceipt>>
  constructor(private readonly db: DB, private readonly clock = Date.now, private readonly joinOrigin?: string, private readonly editableAnswers = true) {
    this.draftBatch = roomBatch(db, (room, requests) => this.saveDrafts(room, requests))
  }

  async library(user: StudentAccount): Promise<PracticeQuiz[]> {
    const groupGrants = await this.db.all<Grant>(grantQuery + ' ORDER BY v.title,g.name', user.id, user.id)
    const coveredSolo = new Set(groupGrants.filter((grant) => grant.solo).map((grant) => grant.quiz_id))
    const independent = await this.db.all<Grant>(publicGrant + ' ORDER BY v.title', publicPracticeGroup)
    const grants = [...groupGrants, ...independent.filter((grant) => !coveredSolo.has(grant.quiz_id))]
    return grants.map((grant) => {
      const questions = questionsOf(grant.questions)
      return {
        id: grant.quiz_id, groupId: grant.group_id, group: grant.group_name, course: grant.course,
        title: grant.title, questions: questions.length, seconds: questions.reduce((sum, q) => sum + q.seconds, 0),
        topics: [...new Set(questions.map((q) => q.topic).filter((topic): topic is string => Boolean(topic)))].sort(),
        solo: Boolean(grant.solo), multiplayer: Boolean(grant.multiplayer), modes: practiceCompatibility(questions),
      }
    })
  }
  private async room(user: StudentAccount, room: string, admitted = true) {
    const member = admitted ? ' AND EXISTS (SELECT 1 FROM practice_players pp WHERE pp.room_id=r.id AND pp.student_id=?)' : ''
    return required(await this.db.one<Room>(roomQuery + ' AND r.id=?' + member, publicPracticeGroup, learnerOwner, publicPracticeGroup, user.id, user.id, user.id, user.id, user.id, room, ...(admitted ? [user.id] : [])), 'Practice room unavailable.')
  }
  private questions(room: Room) {
    const indexed = new Map(questionsOf(room.questions).map((q) => [q.id, q]))
    return (JSON.parse(room.question_ids) as string[]).map((key) => {
      const q = required(indexed.get(key))
      return room.mode === 'lightning' ? { ...q, seconds: room.seconds ?? 10 } : q
    })
  }
  private async pin() {
    for (let attempt = 0; attempt < 20; attempt++) {
      const pin = String(randomInt(100000, 1000000))
      if (!await this.db.one(`SELECT 1 FROM practice_rooms WHERE pin=? AND phase IN ${active}
        UNION ALL SELECT 1 FROM games WHERE pin=? AND phase NOT IN ('COMPLETED','CANCELLED','FINAL_PODIUM') LIMIT 1`, pin, pin)) return pin
    }
    throw new Problem(503, 'A room PIN is temporarily unavailable.')
  }
  async create(user: StudentAccount, input: NewRoom, rematch?: string, personal = false) {
    return this.db.transaction(async () => {
      await allowNewRooms(this.db)
      const previous = rematch ? await this.room(user, rematch) : undefined
      if (previous && (previous.host_id !== user.id || previous.phase !== 'completed'))
        throw new Problem(403, 'Only the host of a completed session can start its rematch.')
      if (previous) input = {
        quiz: previous.quiz_id, group: previous.group_id, kind: previous.kind, mode: previous.mode,
        seconds: previous.seconds ?? undefined,
      }
      const personalKey = previous?.personal_quiz ?? (personal ? input.quiz : null)
      let ownGrant: Grant | undefined
      if (personalKey) {
        await requireVerifiedStudent(this.db, user.id)
        const quiz = await ownedPersonalQuiz(this.db, user.id, personalKey)
        if (quiz.archived) throw new Problem(409, 'Restore this quiz before playing it.')
        ownGrant = {
          quiz_id: quiz.id, group_id: publicPracticeGroup,
          version_id: previous?.version_id ?? await freezeQuizVersion(this.db, quiz),
          title: previous?.title ?? quiz.title, questions: previous?.questions ?? quiz.questions,
          course: 'My Quizzes', group_name: 'Independent practice', solo: 1, multiplayer: 1,
        }
      }
      const available = ownGrant ?? (input.group === publicPracticeGroup
        ? await this.db.one<Grant>(publicGrant + ' AND q.id=?', publicPracticeGroup, input.quiz)
        : await this.db.one<Grant>(grantQuery + ' AND q.id=? AND g.id=?', user.id, user.id, input.quiz, input.group))
      const grant = required(available, 'This quiz is unavailable for practice.')
      if (!grant[input.kind === 'solo' ? 'solo' : 'multiplayer'] || (previous && previous.version_id !== grant.version_id))
        throw new Problem(409, 'This quiz version is no longer available for this practice activity.')
      if (previous) {
        const match = await this.db.one<{ id: string }>('SELECT id FROM practice_rooms WHERE rematch_of=?', previous.id)
        if (match) return match.id
      }
      if (input.retry && input.kind !== 'solo') throw new Problem(422, 'Retry incorrect questions in solo practice.')
      const all = questionsOf(grant.questions)
      let selection = all.filter((q) => !input.topic || q.topic === input.topic)
      if (input.retry) {
        const source = await this.room(user, input.retry)
        if (!source.retain_answers || source.phase !== 'completed' || source.version_id !== grant.version_id || source.group_id !== grant.group_id)
          throw new Problem(409, 'Incorrect questions are unavailable for retry.')
        const correct = await this.db.all<{ round_index: number }>(
          'SELECT round_index FROM practice_answers WHERE room_id=? AND student_id=? AND correct=1', source.id, user.id)
        const solved = new Set(correct.map((row) => row.round_index))
        const missed = new Set(this.questions(source).filter((q, i) => q.type !== 'poll' && !solved.has(i)).map((q) => q.id))
        selection = selection.filter((q) => missed.has(q.id))
      }
      const chosen = previous ? this.questions(previous) : selectPracticeQuestions(selection, input.mode)
      const seconds = input.mode === 'lightning' ? input.seconds ?? 10 : null
      if (seconds !== null && !lightningTimes.some((value) => value === seconds)) throw new Problem(422, 'Choose a supported Lightning duration.')
      const now = this.clock()
      const ongoing = await this.db.one<{ total: number }>(
        'SELECT count(*) AS total FROM practice_rooms WHERE host_id=? AND expires>? AND phase IN ' + active, user.id, now)
      if ((ongoing?.total ?? 0) >= 5) throw new Problem(409, 'Close an existing practice room first.')
      const room = id()
      await this.db.run(`INSERT INTO practice_rooms
        (id,group_id,version_id,host_id,kind,mode,seconds,question_ids,pin,phase,created,expires,rematch_of,answer_policy,retain_answers)
        VALUES (?,?,?,?,?,?,?,?,?,'lobby',?,?,?,?,0)`, room, grant.group_id, grant.version_id, user.id, input.kind, input.mode,
        seconds, JSON.stringify(chosen.map((q) => q.id)), input.kind === 'private' ? await this.pin() : null,
        now, now + lifetime, previous?.id ?? null, this.editableAnswers ? 2 : 1)
      await this.addPlayer(room, user)
      return room
    })
  }
  async createPersonal(user: StudentAccount, quiz: string, kind: PracticeKind, mode: PracticeMode) {
    return this.create(user, { quiz, kind, mode, group: publicPracticeGroup }, undefined, true)
  }
  async rematch(user: StudentAccount, room: string) {
    return this.create(user, { quiz: '', group: '', kind: 'solo', mode: 'classic' }, room)
  }
  private async addPlayer(room: string, user: StudentAccount) {
    await this.db.run('INSERT INTO practice_players VALUES (?,?,?,?,?) ON CONFLICT(room_id,student_id) DO NOTHING',
      room, user.id, user.name, user.avatar, this.clock())
  }
  async admission(pin: string) {
    const room = await this.db.one<{ answer_policy: 1 | 2 }>(
      'SELECT answer_policy FROM practice_rooms WHERE pin=? AND expires>? AND phase IN ' + active, pin, this.clock())
    return room && { mode: 'account' as const, answerPolicy: room.answer_policy, kind: 'practice' as const }
  }
  async join(user: StudentAccount, pin: string) {
    return this.db.transaction(async () => {
      const row = required(await this.db.one<{ id: string }>(
        'SELECT id FROM practice_rooms WHERE pin=? AND expires>? AND phase IN ' + active, pin, this.clock()), 'Practice room unavailable.')
      const room = await this.room(user, row.id, false)
      if (await this.db.one('SELECT 1 FROM practice_players WHERE room_id=? AND student_id=?', room.id, user.id)) return room.id
      if (room.phase !== 'lobby' || room.version_id !== room.granted_version) throw new Problem(409, 'This room is no longer accepting participants.')
      const count = await this.db.one<{ total: number }>('SELECT count(*) AS total FROM practice_players WHERE room_id=?', room.id)
      if ((count?.total ?? 0) >= Math.min(60,(await controlSettings(this.db)).roomPlayers))
        throw new Problem(409,'This practice room is full.')
      await this.addPlayer(room.id, user)
      return room.id
    })
  }
  private async begin(room: Room, index: number, q: Question) {
    const now = this.clock()
    await this.db.run("UPDATE practice_rooms SET phase='question',round_index=?,started=?,deadline=?,expires=? WHERE id=?",
      index, now, now + q.seconds * 1_000, now + lifetime, room.id)
  }
  async action(user: StudentAccount, roomId: string, action: 'start' | 'next' | 'close', index: number) {
    this.draftBatch.seal(roomId)
    await this.db.transaction(async () => {
      const room = await this.room(user, roomId)
      if (room.host_id !== user.id) throw new Problem(403, 'Only the host can manage this room.')
      if (room.expires <= this.clock() || room.phase === 'completed' || room.phase === 'cancelled')
        throw new Problem(409, 'This practice session has ended.')
      if (index !== room.round_index) throw new Problem(409, 'This round has already changed.')
      if (action === 'close') {
        await discardPracticeSubmissions(this.db, roomId)
        await this.db.run("UPDATE practice_rooms SET phase='cancelled',deadline=NULL WHERE id=?", roomId)
        return
      }
      const questions = this.questions(room)
      if (room.phase === 'lobby' && action === 'start') {
        if (room.granted_version !== room.version_id) throw new Problem(409, 'This practice version has changed. Create a new room.')
        await this.begin(room, 0, questions[0])
        return
      }
      if (action !== 'next' || (room.phase !== 'reveal' && !(room.phase === 'question' && this.clock() >= (room.deadline ?? 0))))
        throw new Problem(409, 'Wait until the round finishes.')
      if (room.phase === 'question') await this.lockRound(room, questions[room.round_index])
      const next = room.round_index + 1
      if (questions[next]) await this.begin(room, next, questions[next])
      else await this.finish(room, questions)
    })
  }
  async answerFromSession(raw: string | undefined, room: string, input: AnswerInput, received: number) {
    if (!raw || !/^[A-Za-z0-9_-]{43}$/.test(raw)) throw new Problem(401, 'Sign in to your student account.')
    if (input.revision !== undefined) return this.draftBatch(room, { ...input, raw, received })
    const user = await requireStudentSession(this.db, raw)
    return this.answer(user, room, input.question, input.selected, received)
  }
  async answer(user: StudentAccount, roomId: string, question: string, selected: string[], received: number, update: DraftUpdate = {}) {
    if (update.revision !== undefined) return this.draftBatch(roomId, { ...update, user, question, selected, received })
    return this.db.transaction(async () => {
      const room = await this.room(user, roomId)
      if (room.answer_policy === 2) throw new Problem(409, 'This question has changed.')
      const q = this.questions(room)[room.round_index]
      if (q?.id !== question || room.expires <= received)
        throw new Problem(409, 'This practice question has changed.')
      const prior = await this.db.one<{ selected: string }>(
        'SELECT selected FROM practice_answers WHERE room_id=? AND student_id=? AND round_index=?', roomId, user.id, room.round_index)
      const encoded = JSON.stringify(selected)
      if (prior?.selected === encoded) return false
      if (prior) throw new Problem(409, 'Your answer is already locked.')
      if (room.phase !== 'question' || room.deadline === null || room.started === null || received >= room.deadline || received < room.started)
        throw new Problem(409, 'This practice question is closed.')
      const elapsed = received - room.started
      let score: ReturnType<typeof scoreAnswer>
      try { score = scoreAnswer(q, selected, elapsed) }
      catch (error) { throw new Problem(422, (error as Error).message) }
      await this.db.run('INSERT INTO practice_answers VALUES (?,?,?,?,?,?,?)',
        roomId, user.id, room.round_index, encoded, Number(score.correct), score.points, elapsed)
      const outstanding = await this.db.one(`SELECT 1 FROM practice_players p WHERE p.room_id=? AND NOT EXISTS
       (SELECT 1 FROM practice_answers a WHERE a.room_id=p.room_id AND a.student_id=p.student_id AND a.round_index=?) LIMIT 1`,
        roomId, room.round_index)
      if (!outstanding) await this.db.run("UPDATE practice_rooms SET phase='reveal',deadline=NULL WHERE id=?", roomId)
      return !outstanding
    })
  }
  private async saveDrafts(roomId: string, requests: PracticeDraftRequest[]): Promise<Outcome<AnswerReceipt>[]> {
    return this.db.transaction(async () => {
      const sessions = new Map<string, StudentAccount | undefined>()
      for (const { raw } of requests) if (raw && !sessions.has(raw)) sessions.set(raw, await studentSession(this.db, raw))
      const users = requests.map(({ user, raw }) => user ?? sessions.get(raw!))
      const unauthorized = { error: new Problem(401, 'Sign in to your student account.') }
      if (!users.some(Boolean)) return requests.map(() => unauthorized)
      const room = await this.db.one<Room>('SELECT r.*,v.questions FROM practice_rooms r JOIN quiz_versions v ON v.id=r.version_id WHERE r.id=?', roomId)
      if (!room || room.phase !== 'question' || room.answer_policy !== 2 || room.started === null || room.deadline === null)
        return users.map((user) => user ? { error: new Problem(409, 'This practice question is closed.') } : unauthorized)
      const question = this.questions(room)[room.round_index]
      const rows = await this.db.all<DraftRow & { student_id: string }>(
        'SELECT student_id,revision,selected,elapsed FROM practice_answer_drafts WHERE room_id=? AND round_index=?', roomId, room.round_index)
      const drafts = new Map(rows.map((row) => [row.student_id, row as DraftRow]))
      const changes = new Map<string, DraftRow>()
      const admitted = new Set<string>()
      const result: Outcome<AnswerReceipt>[] = []
      for (const [index, request] of requests.entries()) {
        const user = users[index]
        if (!user) { result.push(unauthorized); continue }
        try {
          const { received, revision, selected } = request
          if (!admitted.has(user.id)) {
            await this.room(user, roomId)
            admitted.add(user.id)
          }
          if (request.question !== question.id || request.round !== room.round_index || !revision)
            throw new Problem(409, 'This practice question has changed.')
          if (received < room.started || received >= room.deadline || received >= room.expires)
            throw new Problem(409, 'This practice question is closed.')
          const { row, receipt } = updateDraft(question, drafts.get(user.id), revision, selected, received - room.started)
          if (row) {
            drafts.set(user.id, row)
            changes.set(user.id, row)
          }
          result.push({ value: receipt })
        } catch (error) {
          if (!(error instanceof Problem)) throw error
          result.push({ error })
        }
      }
      await saveDraftBatch(this.db, 'practice_answer_drafts', roomId, room.round_index, changes)
      return result
    })
  }

  private async lockRound(room: Room, question: Question) {
    if (room.answer_policy === 2) {
      const drafts = await this.db.all<DraftRow & { student_id: string }>(
        'SELECT student_id,revision,selected,elapsed FROM practice_answer_drafts WHERE room_id=? AND round_index=?',
        room.id, room.round_index)
      const rows = drafts.flatMap((draft) => {
        const score = finalizeDraft(question, draft)
        return score ? [{ student: draft.student_id, ...score }] : []
      })
      if (rows.length) await this.db.run(
        'INSERT INTO practice_answers(room_id,student_id,round_index,selected,correct,points,elapsed) VALUES ' +
        rows.map(() => '(?,?,?,?,?,?,?)').join(',') + ' ON CONFLICT(room_id,student_id,round_index) DO NOTHING',
        ...rows.flatMap((answer) => [room.id, answer.student, room.round_index, JSON.stringify(answer.selected),
          Number(answer.correct), answer.points, answer.elapsed]))
      if (drafts.length) await this.db.run('DELETE FROM practice_answer_drafts WHERE room_id=? AND round_index=?', room.id, room.round_index)
    }
    await this.db.run("UPDATE practice_rooms SET phase='reveal',deadline=NULL WHERE id=?", room.id)
  }

  private standings(room: Room, questions: Question[], players: Player[], answers: Answer[], last: number, viewer: string) {
    const byPlayer = new Map<string, Map<number, Answer>>()
    for (const answer of answers) {
      if (!byPlayer.has(answer.student_id)) byPlayer.set(answer.student_id, new Map())
      byPlayer.get(answer.student_id)!.set(answer.round_index, answer)
    }
    const rows = players.map((player) => {
      return { id: hash(room.id + player.student_id).slice(0, 24), name: player.name, avatar: player.avatar,
        student: player.student_id, rank: 0, you: player.student_id === viewer,
        ...practicePerformance(questions, byPlayer.get(player.student_id), last, room.mode) }
    })
    const compare = (a: typeof rows[number], b: typeof rows[number]) => room.mode === 'neural'
      ? b.correct - a.correct || b.score - a.score
      : b.score - a.score || b.correct - a.correct || a.time - b.time
    rows.sort((a, b) => compare(a, b) || a.id.localeCompare(b.id))
    rows.forEach((row, i) => { row.rank = i && compare(row, rows[i - 1]) === 0 ? rows[i - 1].rank : i + 1 })
    return rows
  }
  private players(room: string) {
    return this.db.all<Player>('SELECT student_id,name,avatar FROM practice_players WHERE room_id=? ORDER BY joined,student_id', room)
  }
  private answers(room: string, last: number) {
    return this.db.all<Answer>('SELECT * FROM practice_answers WHERE room_id=? AND round_index<=?', room, last)
  }
  private async finish(room: Room, questions: Question[]) {
    const answers = await this.answers(room.id, room.round_index)
    const rows = await this.standings(room, questions, await this.players(room.id), answers, room.round_index, room.host_id)
    if (!room.retain_answers) await recordMastery(this.db, 'practice', room.id, answers.map(answer => ({
      student: answer.student_id, question: questions[answer.round_index], correct: answer.correct, elapsed: answer.elapsed,
    })))
    for (const row of rows) {
      await this.db.run('INSERT INTO practice_results VALUES (?,?,?,?,?,?,?)',
        room.id, row.student, row.rank, row.score, row.correct, row.questions, row.streak)
    }
    if (!room.retain_answers) await discardPracticeSubmissions(this.db, room.id)
    await this.db.run("UPDATE practice_rooms SET phase='completed',completed=?,deadline=NULL WHERE id=?", this.clock(), room.id)
  }
  private async completedStandings(room: string, viewer: string) {
    const rows = await this.db.all<Pick<PracticeStanding, 'name' | 'avatar' | 'rank' | 'score' | 'correct' | 'questions' | 'streak'> & { student: string }>(
      `SELECT p.student_id AS student,p.name,p.avatar,r.rank,r.score,r.correct,r.questions,r.streak
       FROM practice_results r JOIN practice_players p ON p.room_id=r.room_id AND p.student_id=r.student_id
       WHERE r.room_id=? ORDER BY r.rank,p.student_id`, room)
    return rows.map((row) => ({
      ...row, id: hash(room + row.student).slice(0, 24), you: row.student === viewer,
      time: 0, currentStreak: 0, nodes: [], stages: [],
    }))
  }
  async advance() {
    const now = this.clock()
    const due = await this.db.all<{ id: string }>(`SELECT id FROM practice_rooms WHERE
      (phase='question' AND deadline<=?) OR (phase IN ${active} AND expires<=?)`, now, now)
    if (!due.length) return []
    return this.db.transaction(async () => {
      const changed: string[] = []
      for (const { id } of due) {
        const room = await this.db.one<Room>('SELECT r.*,v.questions FROM practice_rooms r JOIN quiz_versions v ON v.id=r.version_id WHERE r.id=?', id)
        if (!room || room.phase === 'completed' || room.phase === 'cancelled') continue
        if (room.expires <= now) {
          await discardPracticeSubmissions(this.db, id)
          await this.db.run("UPDATE practice_rooms SET phase='cancelled',deadline=NULL WHERE id=?", id)
        } else if (room.phase === 'question' && now >= (room.deadline ?? Infinity))
          await this.lockRound(room, this.questions(room)[room.round_index])
        else continue
        changed.push(id)
      }
      return changed
    })
  }
  async state(user: StudentAccount, roomId: string): Promise<PracticeState> {
    return this.db.exclusive(async () => {
      const room = await this.room(user, roomId)
      const players = await this.players(room.id)
      const questions = this.questions(room)
      const now = this.clock()
      const phase = room.phase === 'completed' || room.phase === 'cancelled' ? room.phase
        : room.expires <= now ? 'cancelled'
          : room.phase === 'question' && now >= (room.deadline ?? 0) ? 'reveal' : room.phase
      if (room.answer_policy === 2 && phase === 'reveal' && room.phase === 'question') await this.db.transaction(() => this.lockRound(room, questions[room.round_index]))
      const reveal = phase === 'reveal'
      const visible = phase === 'question' || reveal
      const q = visible ? questions[room.round_index] : undefined
      const completed = phase === 'completed'
      const answers = q || (completed && room.retain_answers) ? await this.answers(room.id, room.round_index) : []
      const own = q && answers.find((a) => a.student_id === user.id && a.round_index === room.round_index)
      const draft = room.answer_policy === 2 && phase === 'question' ? await this.db.one<DraftRow>(
        'SELECT selected,revision,elapsed FROM practice_answer_drafts WHERE room_id=? AND round_index=? AND student_id=?',
        room.id,room.round_index,user.id) : undefined
      const standings = completed && !room.retain_answers
        ? await this.completedStandings(room.id, user.id)
        : reveal || completed || (visible && room.round_index > 0)
          ? this.standings(room, questions, players, answers, room.round_index - Number(phase === 'question'), user.id) : []
      const progress = room.mode === 'level' && room.round_index >= 0
        ? practiceProgress(questions, room.round_index, phase) : undefined
      const safe = ({ student: _student, time: _time, ...row }: typeof standings[number]): PracticeStanding => row
      const personal = standings.find((row) => row.you)
      const match = phase === 'completed' ? await this.db.one<{ id: string }>(
        'SELECT id FROM practice_rooms WHERE rematch_of=?', room.id) : undefined
      return {
        id: room.id, title: room.title, mode: room.mode, kind: room.kind, group: room.group_name, quizId: room.quiz_id, groupId: room.group_id,
        joinOrigin: this.joinOrigin, pin: phase === 'lobby' ? room.pin : null, phase, index: room.round_index, total: questions.length,
        serverTime: now, deadline: phase === 'question' ? room.deadline : null, host: room.host_id === user.id,
        players: players.map(({ student_id, ...player }) => ({ ...player, id: hash(room.id + student_id).slice(0, 24) })),
        question: q && playerQuestion(publicQuestion(q), room.id, user.id),
        difficulty: q && room.mode === 'level' ? difficulty(q) : undefined,
        progress,
        selected: own ? JSON.parse(own.selected) as string[] : undefined,
        answerPolicy: room.answer_policy,
        draft: draft ? { revision: draft.revision, selected: selectedDraft(draft) } : undefined,
        reveal: q && reveal ? {
          correct: q.type === 'poll' ? [] : q.answers.filter((a) => a.correct).map((a) => a.id),
          explanation: q.explanation, interaction: q.interaction, yourCorrect: q.type !== 'poll' && own ? Boolean(own.correct) : undefined,
          partial: room.answer_policy === 2 && own ? partialDetails(q, own) : undefined,
        } : undefined,
        me: personal ? safe(personal) : undefined,
        standings: reveal || phase === 'completed' ? (questions.every((q) => q.type === 'poll') ? [] : standings.map(safe)) : undefined,
        rematch: match?.id ?? null, canReview: completed && room.version_id === room.granted_version,
        canRetry: completed && Boolean(room.retain_answers) && room.version_id === room.granted_version,
      }
    })
  }
  async authorize(user: StudentAccount, roomId: string) {
    await this.room(user, roomId)
  }
  async review(user: StudentAccount, roomId: string) {
    const room = await this.room(user, roomId)
    if (room.phase !== 'completed' || room.granted_version !== room.version_id)
      throw new Problem(403, 'Review is unavailable for this quiz version.')
    const own = new Map((room.retain_answers ? await this.answers(room.id, room.round_index) : []).filter((a) => a.student_id === user.id).map((a) => [a.round_index, a]))
    return this.questions(room).map((q, index) => ({
      question: playerQuestion(publicQuestion(q), room.id, user.id),
      selected: own.get(index) ? JSON.parse(own.get(index)!.selected) as string[] : [],
      correct: q.type === 'poll' ? [] : q.answers.filter((a) => a.correct).map((a) => a.id),
      explanation: q.explanation, interaction: q.interaction, solved: Boolean(own.get(index)?.correct),
    }))
  }
  async permitsMedia(user: StudentAccount, reference: string, owner: string, roomId: string) {
    try {
      const room = await this.room(user, roomId)
      if (room.owner !== owner || room.phase === 'cancelled' || (room.phase !== 'completed' && room.expires <= this.clock())
        || (room.phase === 'completed' && room.granted_version !== room.version_id)) return false
      return this.questions(room).slice(0, room.round_index + 1).some((q) => questionAssets(q).includes(reference))
    } catch (error) {
      if (error instanceof Problem) return false
      throw error
    }
  }
}
