export const rankingModes = ['accuracy', 'speed'] as const
export type RankingMode = (typeof rankingModes)[number]
export const defaultRankingMode: RankingMode = 'accuracy'
export const accuracyPointsPerCorrect = 1000

export const leaderboardMetrics = ['points', 'accuracy'] as const
export type LeaderboardMetric = (typeof leaderboardMetrics)[number]

export function accuracyRatio(correct: number, questions: number) {
  return questions > 0 ? correct / questions : 0
}
