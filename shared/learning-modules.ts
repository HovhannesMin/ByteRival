export const learningModules = ['pwa', 'analytics', 'quizAi', 'interview', 'code'] as const
export type LearningModule = typeof learningModules[number]
export type LearningFlags = Record<LearningModule, boolean>
export const closedLearningFlags: LearningFlags = { pwa: false, analytics: false, quizAi: false, interview: false, code: false }
