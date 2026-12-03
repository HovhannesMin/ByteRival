import { describe, expect, it } from 'vitest'
import { buildAchievements } from '../server/achievements'
import { playerQuestion, publicQuestion } from '../server/answer-order'
import { questionSchema, quizIssue, streakStats, type Question, type Ranking } from '../shared/model'

const question: Question = {
  id: 'code-1', type: 'code', language: 'HTML', text: 'Choose the markup',
  seconds: 15, points: 1000, mode: 'speed', shuffle: true, explanation: 'Private explanation', code: '<main>',
  answers: ['a','b','c','d'].map((id, index) => ({
    id, text: '', code: index ? '<p>Example</p>' : '<script>unsafe()</script>', correct: index === 0,
  })),
}

describe('V1.1 answer presentation', () => {
  it('keeps the same option identity and color slot after per-player shuffling', () => {
    const canonical = publicQuestion(question)
    const forPlayer = playerQuestion(canonical, 'room', 'student')
    expect(playerQuestion(canonical, 'room', 'student')).toEqual(forPlayer)
    const permutations = Array.from({ length: 12 }, (_, index) =>
      playerQuestion(canonical, 'room', 'student-' + index).answers.map((a) => a.id).join(''),
    )
    expect(new Set(permutations).size).toBeGreaterThan(1)
    expect(canonical.answers.map((a) => a.id)).toEqual(['a','b','c','d'])
    expect(forPlayer.answers.map((a) => a.canonicalIndex).sort()).toEqual([0,1,2,3])
    expect(forPlayer.answers.every((a) => a.id === question.answers[a.canonicalIndex].id && !('correct' in a))).toBe(true)
    expect(forPlayer).not.toHaveProperty('explanation')
    expect(playerQuestion({ ...canonical, shuffle: false }, 'room', 'student').answers).toEqual(canonical.answers)
  })

  it('accepts text-free code options and rejects a challenge without any source', () => {
    expect(quizIssue({ questions: [question] })).toBeUndefined()
    const blank = { ...question, code: '', answers: question.answers.map((x) => ({ ...x, code: '' })) }
    expect(quizIssue({ questions: [blank] })).toMatch(/needs a code snippet/)
  })

  it('preserves C snippets when a Code Challenge is exported and imported as JSON', () => {
    const source = '#include <stdio.h>\nint main(void) { puts("Hello"); return 0; }'
    const challenge = questionSchema.parse({ ...question, language: 'C', code: source })
    const restored = questionSchema.parse(JSON.parse(JSON.stringify(challenge)))
    expect(restored).toMatchObject({ language: 'C', code: source })
    expect(publicQuestion(restored)).toMatchObject({ language: 'C', code: source })
  })
})

describe('V1.1 achievements', () => {
  it('keeps longest streak across wrong and unanswered questions and ignores skipped rounds', () => {
    const attempts = [0,1,3,4,6,7].map((question_index) => ({ question_index, correct: Number(question_index !== 6) }))
    expect(streakStats(attempts, 7, new Set([2]))).toEqual({ current: 1, longest: 4 })
  })

  it('awards tied fastest time and streaks to every eligible player without changing scores', () => {
    const rankings: Ranking[] = ['student-a', 'student-b'].map((id, i) => ({
      id, name: id, avatar: 1, score: 4700, correct: 5, correctTime: 5000, answered: 5, questions: 5,
      streak: 5, latest: 940, rank: i + 1, movement: 0,
    }))
    const rounds = Array.from({ length: 6 }, (_, question_index) => ({ question_index, skipped: Number(question_index === 2) }))
    const answers = rankings.flatMap((r) => rounds.map(({ question_index }) => ({
      participant_id: r.id, question_index, correct: Number(question_index !== 2), elapsed: 1000,
    })))
    const snapshot = buildAchievements(rankings, rounds, answers, rounds.map(() => question), new Map(), new Map())
    for (const row of snapshot) {
      expect(row).toMatchObject({ version: 1, eligible: 5, longestStreak: 5, accuracy: 1 })
      expect(row.achievements.map((item) => item.id)).toEqual(expect.arrayContaining(['perfect','streak-master','unstoppable','fastest','finisher']))
      expect(row.achievements.every((item) => item.description.en.length > 12 && item.description.hy.length > 12)).toBe(true)
    }
    expect(rankings.map((r) => r.score)).toEqual([4700,4700])
  })
})
