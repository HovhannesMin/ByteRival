import { defaultRankingMode } from '../shared/ranking'
import { z } from 'zod'
import { difficulties, identifiers, questionSchema, types, type Question } from '../shared/model'
import { id, Problem, required, type DB } from './db'

export const bankInput = z.object({ course_id: identifiers.nullish(), question: questionSchema, revision: z.number().int().positive().optional() })
export const bankFilter = z.object({
  search: z.string().trim().max(120).optional(), course: identifiers.optional(),
  topic: z.string().trim().max(100).optional(), tag: z.string().trim().max(40).optional(),
  difficulty: z.enum(difficulties).optional(), kind: z.enum(types).optional(),
  archived: z.enum(['0', '1']).default('0'), sort: z.enum(['updated', 'created', 'title']).default('updated'),
  page: z.coerce.number().int().min(1).max(10000).default(1),
})
type Row = Omit<BankEntry, 'question'> & { question: string; prompt: string; kind: string }
export type BankEntry = {
  id: string; course_id: string | null; revision: number; archived: number;
  created: number; updated: number; question: Question;
}
const decode = (row: Row): BankEntry => ({
  id: row.id, course_id: row.course_id, revision: row.revision, archived: row.archived,
  created: row.created, updated: row.updated, question: JSON.parse(row.question) as Question,
})
const columns = 'id,course_id,revision,archived,created,updated,question'
const pattern = (value: string) => value.toLowerCase().replace(/[!%_]/g, '!$&')
const pageSize = 24
export async function bankList(db: DB, owner: string, input: z.infer<typeof bankFilter>) {
  const values: (string | number)[] = [owner, Number(input.archived)]
  let where = 'owner=? AND archived=?'
  for (const [column, value] of [['course_id', input.course], ['difficulty', input.difficulty], ['kind', input.kind], ['topic', input.topic?.toLowerCase()]] as const) {
    if (value) { where += ' AND ' + column + '=?'; values.push(value) }
  }
  if (input.search) {
    where += " AND (lower(prompt) LIKE ? ESCAPE '!' OR topic LIKE ? ESCAPE '!')"
    const term = '%' + pattern(input.search) + '%'
    values.push(term, term)
  }
  if (input.tag) { where += " AND tags LIKE ? ESCAPE '!'"; values.push('%|' + pattern(input.tag) + '|%') }
  const order = { updated: 'updated DESC', created: 'created DESC', title: 'lower(prompt)' }[input.sort]
  const rows = await db.all<Row>(`SELECT ${columns} FROM question_bank WHERE ${where} ORDER BY ${order},id LIMIT ? OFFSET ?`,
    ...values, pageSize + 1, (input.page - 1) * pageSize)
  return { rows: rows.slice(0, pageSize).map(decode), hasMore: rows.length > pageSize }
}
export async function bankEntry(db: DB, owner: string, key: string) {
  return decode(required(await db.one<Row>(`SELECT ${columns} FROM question_bank WHERE owner=? AND id=?`, owner, key)))
}
export async function writeBank(db: DB, owner: string, input: z.infer<typeof bankInput>, key?: string) {
  const { source: _source, ...question } = input.question
  const now = Date.now()
  const tags = [...new Set((question.tags ?? []).map((tag) => tag.trim().replaceAll('|', ' ').toLowerCase()))]
  const values = [input.course_id ?? null, JSON.stringify(question), question.text, question.topic?.toLowerCase() ?? '',
    '|' + tags.join('|') + '|', question.difficulty ?? 'unspecified', question.type] as const
  return db.transaction(async () => {
    if (key) {
      const current = await bankEntry(db, owner, key)
      if (current.archived) throw new Problem(409, 'Restore this question before editing it.')
      if (input.revision !== current.revision) throw new Problem(409, 'This question changed. Reload it before saving.')
      await db.run(`UPDATE question_bank SET course_id=?,question=?,prompt=?,topic=?,tags=?,difficulty=?,kind=?,
        revision=revision+1,updated=? WHERE id=? AND owner=?`, ...values, now, key, owner)
      return bankEntry(db, owner, key)
    }
    const created = id()
    await db.run('INSERT INTO question_bank VALUES (?,?,?,?,?,?,?,?,?,1,0,?,?)', created, owner, ...values, now, now)
    return bankEntry(db, owner, created)
  })
}

export async function applyBank(db: DB, owner: string, keys: string[], target: { quiz?: string; course?: string; title?: string }) {
  return db.transaction(async () => {
    const entries = await db.all<Row>(`SELECT ${columns} FROM question_bank WHERE owner=? AND archived=0
      AND id IN (${keys.map(() => '?').join(',')})`, owner, ...keys)
    const byId = new Map(entries.map((row) => [row.id, decode(row)]))
    if (byId.size !== keys.length) throw new Problem(404, 'One or more questions are unavailable.')
    const copies = keys.map((key) => {
      const entry = byId.get(key)!
      return { ...entry.question, id: id(), source: { id: entry.id, revision: entry.revision } }
    })
    const now = Date.now()
    if (target.quiz) {
      const current = required(await db.one<{ questions: string; status: string }>(
        'SELECT questions,status FROM quizzes WHERE owner=? AND id=?', owner, target.quiz))
      if (current.status !== 'draft') throw new Problem(409, 'Choose a draft quiz.')
      const questions = JSON.parse(current.questions) as Question[]
      const origins = new Set(questions.map((q) => q.source?.id))
      const appended = copies.filter((q) => !origins.has(q.source.id))
      if (!appended.length) throw new Problem(409, 'The draft already contains these questions.')
      await db.run('UPDATE quizzes SET questions=?,updated=? WHERE owner=? AND id=?', JSON.stringify([...questions, ...appended]), now, owner, target.quiz)
      return { id: target.quiz, added: appended.length }
    }
    const course = required(await db.one<{ id: string }>('SELECT id FROM courses WHERE owner=? AND id=? AND archived=0', owner, target.course!))
    const quiz = id()
    await db.run('INSERT INTO quizzes(id,owner,course_id,title,description,cover,questions,status,updated,ranking_mode) VALUES (?,?,?,?,?,?,?,\'draft\',?,?)', quiz, owner, course.id, target.title!, '', null, JSON.stringify(copies), now, defaultRankingMode)
    return { id: quiz, added: copies.length }
  })
}
