import { createHash } from 'node:crypto'
import type { PublicQuestion, Question } from '../shared/model'

export function publicQuestion(q: Question): PublicQuestion {
  const { answers, explanation: _explanation, interaction, source: _source, topic: _topic, tags: _tags, difficulty: _difficulty, ...rest } = q
  return {
    ...rest,
    answers: answers.map(({ correct: _correct, ...answer }, canonicalIndex) => ({ ...answer, canonicalIndex })),
    interaction: interaction?.kind === 'puzzle' ? { kind: 'puzzle', items: [...interaction.items].sort((a, b) => a.id.localeCompare(b.id)) }
      : interaction?.kind === 'match' ? { kind: 'match', left: [...interaction.left].sort((a, b) => a.id.localeCompare(b.id)),
        right: [...interaction.right].sort((a, b) => a.id.localeCompare(b.id)) }
      : interaction?.kind === 'typed' ? { kind: 'typed' } : undefined,
  }
}

export function playerQuestion(q: PublicQuestion, game: string, player: string): PublicQuestion {
  const value = q.interaction
  if (value?.kind === 'puzzle') return { ...q, interaction: { ...value, items: shuffled(value.items, [game, player, q.id, 'puzzle']) } }
  if (value?.kind === 'match') return { ...q, interaction: { ...value, left: shuffled(value.left, [game, player, q.id, 'left']),
    right: shuffled(value.right, [game, player, q.id, 'right']) } }
  // The editor's shuffle setting lets authors preserve positional references.
  if (!q.shuffle || q.type === 'boolean') return q
  return { ...q, answers: shuffled(q.answers, [game, player, q.id]) }
}

function shuffled<T>(items: T[], seed: string[]) {
  const answers = [...items]
  let counter = 0
  for (let i = answers.length - 1; i > 0; i--) {
    const bound = i + 1
    const limit = 2 ** 32 - (2 ** 32 % bound)
    let sample = limit
    while (sample >= limit) {
      sample = createHash('sha256').update(JSON.stringify([...seed, counter++])).digest().readUInt32BE(0)
    }
    const j = sample % bound
    ;[answers[i], answers[j]] = [answers[j], answers[i]]
  }
  return answers
}
