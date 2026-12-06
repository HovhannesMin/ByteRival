import type { AnswerReceipt, PartialCredit } from '../shared/answer-policy'
import { multipleCredit, normalizeTypedAnswer, scoreAnswer, type Question } from '../shared/model'
import { Problem, type DB } from './db'

export type DraftRow = { selected: string; revision: number; elapsed: number }

export function selectedDraft(row?: DraftRow) {
  return row ? JSON.parse(row.selected) as string[] : []
}

function normalizeDraft(q: Question, selected: string[]): string[] {
  const rule = q.interaction
  if (rule?.kind === 'typed') {
    if (selected.length > 1 || (selected[0]?.length ?? 0) > 500)
      throw new Problem(422, 'Enter an answer of up to 500 characters.')
    return selected[0]?.trim() ? selected : []
  }
  if (!selected.length) return []
  if (new Set(selected).size !== selected.length) throw new Problem(422, 'Choose a valid answer.')
  if (rule?.kind === 'match') {
    const left = new Set(rule.left.map((item) => item.id))
    const right = new Set(rule.right.map((item) => item.id))
    for (const match of selected) {
      const [a, b, extra] = match.split(':')
      if (extra !== undefined || !left.delete(a) || !right.delete(b))
        throw new Problem(422, 'Match each item to a different partner.')
    }
    return [...selected].sort()
  }
  if (rule?.kind === 'puzzle') {
    const known = new Set(rule.items.map((item) => item.id))
    if (selected.length !== known.size || selected.some((item) => !known.has(item)))
      throw new Problem(422, 'Arrange each puzzle item once.')
    return selected
  }
  if (selected.some((item) => !q.answers.some((option) => option.id === item)) ||
    (q.type !== 'multiple' && selected.length > 1)) throw new Problem(422, 'Choose a valid answer.')
  return q.type === 'multiple' ? [...selected].sort() : selected
}

export function updateDraft(q: Question, prior: DraftRow | undefined, revision: number, selected: string[], elapsed: number) {
  const canonical = normalizeDraft(q, selected)
  const encoded = JSON.stringify(canonical)
  const previous = prior?.revision ?? 0
  const receipt = (stale: boolean): AnswerReceipt =>
    ({ revision: previous, selected: selectedDraft(prior), ...(stale && { stale: true }) })
  if (revision <= previous) return { receipt: receipt(revision !== previous || encoded !== (prior?.selected ?? '[]')) }
  if (revision !== previous + 1) return { receipt: receipt(true) }
  const rule = q.interaction
  const same = encoded === prior?.selected || (Boolean(prior && canonical.length) && rule?.kind === 'typed' &&
    normalizeTypedAnswer(canonical[0], rule) === normalizeTypedAnswer(selectedDraft(prior)[0] ?? '', rule))
  return {
    receipt: { selected: canonical, revision },
    row: { selected: encoded, revision, elapsed: same && prior ? prior.elapsed : elapsed },
  }
}

export type DraftTable = 'answer_drafts' | 'practice_answer_drafts'
const fields = {
  answer_drafts: ['game_id', 'question_index', 'participant_id'],
  practice_answer_drafts: ['room_id', 'round_index', 'student_id'],
} as const
export async function saveDraftBatch(db: DB, table: DraftTable, room: string, index: number, drafts: ReadonlyMap<string, DraftRow>) {
  if (!drafts.size) return
  const keys = fields[table].join(',')
  await db.run(`INSERT INTO ${table}(${keys},revision,selected,elapsed) VALUES ` +
    [...drafts].map(() => '(?,?,?,?,?,?)').join(',') +
    ` ON CONFLICT(${keys}) DO UPDATE SET revision=excluded.revision,selected=excluded.selected,elapsed=excluded.elapsed`,
    ...[...drafts].flatMap(([player, row]) => [room, index, player, row.revision, row.selected, row.elapsed]))
}

export function finalizeDraft(q: Question, draft: DraftRow) {
  const selected = selectedDraft(draft)
  if (!selected.length) return
  const score = q.interaction?.kind === 'match' && selected.length < q.interaction.left.length
    ? { correct: false, points: 0 } : scoreAnswer(q, selected, draft.elapsed, true)
  return { selected, elapsed: draft.elapsed, ...score }
}

export function partialDetails(q: Question, answer?: { selected: string | string[]; points: number; correct: number | boolean }): PartialCredit | undefined {
  if (q.type !== 'multiple' || !answer || answer.correct) return
  const selected = typeof answer.selected === 'string' ? JSON.parse(answer.selected) as string[] : answer.selected
  const credit = multipleCredit(q, selected)
  if (credit.fraction > 0) return { selectedCorrect: credit.selectedCorrect, totalCorrect: credit.totalCorrect, points: answer.points }
}
