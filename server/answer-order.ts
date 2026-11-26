import { createHash } from 'node:crypto'
import type { PublicQuestion, Question } from '../shared/model'

export function publicQuestion(q: Question): PublicQuestion {
  const { answers, explanation: _explanation, ...rest } = q
  return {
    ...rest,
    answers: answers.map(({ correct: _correct, ...answer }, canonicalIndex) => ({ ...answer, canonicalIndex })),
  }
}

export function playerQuestion(q: PublicQuestion, game: string, player: string): PublicQuestion {
  // The editor's shuffle setting lets authors preserve positional references.
  if (!q.shuffle || q.type === 'boolean') return q
  const answers = [...q.answers]
  let counter = 0
  for (let i = answers.length - 1; i > 0; i--) {
    const bound = i + 1
    const limit = 2 ** 32 - (2 ** 32 % bound)
    let sample = limit
    while (sample >= limit) {
      sample = createHash('sha256').update(JSON.stringify([game, player, q.id, counter++])).digest().readUInt32BE(0)
    }
    const j = sample % bound
    ;[answers[i], answers[j]] = [answers[j], answers[i]]
  }
  return { ...q, answers }
}
