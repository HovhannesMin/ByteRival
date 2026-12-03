import { compareRank } from '../shared/model'
import type { Leader, Question, Ranking } from '../shared/model'
import { accuracyPointsPerCorrect, type RankingMode } from '../shared/ranking'

export function questionForRanking(question: Question, mode: RankingMode): Question {
  return mode === 'accuracy' && question.type !== 'poll'
    ? { ...question, mode: 'accuracy', points: accuracyPointsPerCorrect }
    : question
}

const accuracyOrder = (a: Ranking, b: Ranking) =>
  b.correct - a.correct || b.score - a.score || a.correctTime - b.correctTime

export function rankSession<T extends Ranking>(rows: T[], mode: RankingMode) {
  const ordered = [...rows].sort((a, b) => {
    const legacyOrder = () => compareRank({ ...a, id: a.student ?? a.id }, { ...b, id: b.student ?? b.id })
    return mode === 'accuracy' ? accuracyOrder(a, b) || legacyOrder() : legacyOrder()
  })
  let rank = 0
  return ordered.map((row, index) => {
    if (!index || mode === 'speed' || accuracyOrder(ordered[index - 1], row)) rank = index + 1
    return { ...row, rank }
  })
}

export function rankAccuracyBoard(rows: Leader[]) {
  const compare = (a: Leader, b: Leader) =>
    b.correct * a.questions - a.correct * b.questions || b.questions - a.questions
  const ordered = rows.filter((row) => row.questions > 0)
    .sort((a, b) => compare(a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  let rank = 0
  return ordered.map((row, index) => {
    if (!index || compare(ordered[index - 1], row)) rank = index + 1
    return { ...row, rank }
  })
}
