import { z } from 'zod'
import { difficulties, identifiers, types, type Question } from '../shared/model'
import type { DB } from './db'

export const analyticsFilter = z.object({
  course: identifiers.optional(), group: identifiers.optional(), quiz: identifiers.optional(), session: identifiers.optional(),
  from: z.coerce.number().int().nonnegative().optional(), to: z.coerce.number().int().nonnegative().optional(),
  kind: z.enum(types).optional(), topic: z.string().trim().max(100).optional(), difficulty: z.enum(difficulties).optional(),
})
type Session = { id: string; version_id: string; title: string; questions: string; course: string; group_name: string;
  completed: number; ranked: number; invalidated: number; eligible: number }
type Submission = { game_id: string; question_index: number; selected: string; elapsed: number; correct: number }
type Round = { game_id: string; question_index: number; skipped: number }

export function describeAnswer(q: Question, selected: string[]): string[] {
  const value = q.interaction
  if (value?.kind === 'typed') return selected
  if (value?.kind === 'puzzle') return selected.map((id) => value.items.find((item) => item.id === id)?.text ?? id)
  if (value?.kind === 'match') return selected.map((pair) => {
    const [left, right] = pair.split(':')
    const item = (items: typeof value.left, id: string) => {
      const found = items.find((i) => i.id === id)
      return found?.text || found?.imageAlt || id
    }
    return item(value.left, left) + ' ↔ ' + item(value.right, right)
  })
  return selected.map((id) => {
    const found = q.answers.find((answer) => answer.id === id)
    return found?.text || found?.code || found?.imageAlt || ''
  })
}
const median = (values: number[]) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
}
const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
const limit = 60
export async function questionAnalytics(db: DB, owner: string, filters: z.infer<typeof analyticsFilter>) {
  const bind: (string | number)[] = [owner]
  let where = "c.owner=? AND x.completed IS NOT NULL AND x.retain_answers=1 AND x.phase IN ('FINAL_PODIUM','COMPLETED')"
  for (const [predicate, value] of [['c.id=?', filters.course], ['g.id=?', filters.group], ['a.quiz_id=?', filters.quiz],
    ['x.id=?', filters.session], ['x.completed>=?', filters.from], ['x.completed<=?', filters.to]] as const) {
    if (value !== undefined) { where += ' AND ' + predicate; bind.push(value) }
  }
  const candidates = await db.all<Session>(`SELECT x.id,x.version_id,x.completed,x.ranked,x.invalidated,v.title,v.questions,
    c.title AS course,g.name AS group_name,(SELECT COUNT(*) FROM participants p WHERE p.game_id=x.id AND p.removed=0) AS eligible
    FROM games x JOIN quiz_versions v ON v.id=x.version_id JOIN assignments a ON a.id=x.assignment_id
    JOIN groups g ON g.id=a.group_id JOIN courses c ON c.id=g.course_id
    WHERE ${where} ORDER BY x.completed DESC,x.id LIMIT ?`, ...bind, limit + 1)
  const sessions = candidates.slice(0, limit)
  const keys = sessions.map((session) => session.id)
  const inScope = keys.map(() => '?').join(',')
  const rounds = keys.length ? await db.all<Round>(
    `SELECT game_id,question_index,skipped FROM rounds WHERE game_id IN (${inScope}) ORDER BY question_index`, ...keys) : []
  const answers = keys.length ? await db.all<Submission>(
    `SELECT game_id,question_index,selected,elapsed,correct FROM answers WHERE game_id IN (${inScope})`, ...keys) : []
  const byRound = new Map<string, Submission[]>()
  const byGame = new Map<string, Round[]>()
  for (const row of answers) {
    const key = row.game_id + ':' + row.question_index
    const rows = byRound.get(key) ?? []
    rows.push(row)
    byRound.set(key, rows)
  }
  for (const row of rounds) {
    const list = byGame.get(row.game_id) ?? []
    list.push(row)
    byGame.set(row.game_id, list)
  }
  const scope = new Set<string>()
  const responseTimes: number[] = []
  const rows = sessions.flatMap((session) => {
    const questions: Question[] = JSON.parse(session.questions)
    return (byGame.get(session.id) ?? []).flatMap((round) => {
      const q = questions[round.question_index]
      if (!q || (filters.kind && q.type !== filters.kind) ||
          (filters.topic && filters.topic.toLowerCase() !== (q.topic?.toLowerCase() || 'unspecified')) ||
          (filters.difficulty && (q.difficulty ?? 'unspecified') !== filters.difficulty)) return []
      scope.add(session.id)
      const votes = byRound.get(round.game_id + ':' + round.question_index) ?? []
      const pending = round.skipped ? [] : votes
      const scored = !round.skipped && q.type !== 'poll'
      const correct = scored ? pending.filter((row) => row.correct).length : 0
      const parsed = pending.map((row) => ({ ...row, selected: JSON.parse(row.selected) as string[] }))
      const counts = new Map<string, number>()
      const variants = new Map<string, { answer: string[]; correct: boolean; count: number }>()
      for (const answer of parsed) {
        for (const id of answer.selected) if (!q.interaction) counts.set(id, (counts.get(id) ?? 0) + 1)
        if (q.interaction) {
          const display = describeAnswer(q, answer.selected)
          const key = JSON.stringify([display, answer.correct])
          const variant = variants.get(key) ?? { answer: display, correct: Boolean(answer.correct), count: 0 }
          variant.count++
          variants.set(key, variant)
        }
      }
      const perPair = q.interaction?.kind === 'match' ? q.interaction.pairs.map(([left, right]) => ({
        label: describeAnswer(q, [left + ':' + right])[0], correct: parsed.filter((entry) => entry.selected.includes(left + ':' + right)).length,
      })) : []
      const times = pending.map((row) => row.elapsed)
      if (scored) responseTimes.push(...times)
      return [{
        session: session.id, version: session.version_id, title: session.title, course: session.course, group: session.group_name,
        date: session.completed, index: round.question_index, prompt: q.text, kind: q.type, source: q.source,
        topic: q.topic || 'Unspecified', tags: q.tags ?? [], difficulty: q.difficulty ?? 'unspecified',
        skipped: Boolean(round.skipped), eligible: session.eligible, submitted: pending.length, correct,
        incorrect: scored ? pending.length - correct : 0, unanswered: round.skipped ? 0 : Math.max(0, session.eligible - pending.length),
        averageMs: mean(times), medianMs: median(times),
        options: q.answers.map((option) => ({
          id: option.id, text: option.text || option.code || option.imageAlt || '',
          image: option.image, alt: option.imageAlt, correct: scored && option.correct, count: counts.get(option.id) ?? 0,
        })),
        solution: round.skipped ? undefined : q.interaction, perPair,
        common: [...variants.values()].sort((a, b) => b.count - a.count).slice(0, 8),
      }]
    })
  })
  const competitive = rows.filter((q) => !q.skipped && q.kind !== 'poll')
  const totals = competitive.reduce((total, row) => ({
    eligible: total.eligible + row.eligible, submitted: total.submitted + row.submitted, correct: total.correct + row.correct,
    incorrect: total.incorrect + row.incorrect, unanswered: total.unanswered + row.unanswered,
  }), { eligible: 0, submitted: 0, correct: 0, incorrect: 0, unanswered: 0 })
  const topics = new Map<string, { topic: string; correct: number; eligible: number; submitted: number; questions: number }>()
  for (const row of competitive) {
    const key = row.topic.toLowerCase()
    const topic = topics.get(key) ?? { topic: row.topic, correct: 0, eligible: 0, submitted: 0, questions: 0 }
    topic.correct += row.correct
    topic.eligible += row.eligible
    topic.submitted += row.submitted
    topic.questions++
    topics.set(key, topic)
  }
  const selected = sessions.filter((session) => scope.has(session.id))
  const members = selected.length ? await db.all<{ student: string }>(
    `SELECT DISTINCT coalesce(student_id,linked_student_id) AS student FROM participants WHERE removed=0
    AND coalesce(student_id,linked_student_id) IS NOT NULL AND game_id IN (${selected.map(() => '?').join(',')})`, ...selected.map((s) => s.id)) : []
  const minSample = Math.max(5, Number(process.env.QA_ANALYTICS_MIN_SAMPLE) || 15)
  const trend = selected.map((session) => {
    const questions = competitive.filter((q) => q.session === session.id)
    return { id: session.id, title: session.title, date: session.completed,
      eligible: questions.reduce((sum, q) => sum + q.eligible, 0), correct: questions.reduce((sum, q) => sum + q.correct, 0) }
  }).filter((session) => session.eligible > 0).reverse()
  return {
    rows, topics: [...topics.values()].sort((a, b) => a.topic.localeCompare(b.topic)), trend,
    total: { ...totals, ranked: selected.filter((session) => session.ranked && !session.invalidated).length,
      scoredQuestions: competitive.length, uniqueRoster: members.length, participations: selected.reduce((sum, s) => sum + s.eligible, 0),
      averageMs: mean(responseTimes), medianMs: median(responseTimes) },
    minSample, truncated: candidates.length > limit,
    sessions: sessions.map(({ id, title, completed }) => ({ id, title, completed })),
  }
}
export type QuestionAnalytics = Awaited<ReturnType<typeof questionAnalytics>>
