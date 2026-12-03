import type { Interaction, PublicQuestion } from './model'
import type { PracticeMode, PracticeQuiz, PracticeState } from './practice'

export const guestDifficulties = ['easy', 'medium', 'hard', 'unspecified'] as const
export type GuestDifficulty = typeof guestDifficulties[number]
export type GuestQuiz = {
  id: string; title: string; description: string; topics: string[]; difficulties: GuestDifficulty[]
  modes: PracticeQuiz['modes']; questions: number; seconds: number
}
export type GuestCatalog = { quizzes: GuestQuiz[]; topics: string[]; more: boolean }
export type GuestMetrics = {
  points: number; correct: number; incorrect: number; unanswered: number; accuracy: number | null
  streak: number; currentStreak: number; nodes: number[]
}
export type GuestState = {
  id: string; quiz: string; title: string; mode: PracticeMode; seconds?: number
  phase: 'question' | 'reveal' | 'completed'; index: number; total: number
  serverTime: number; deadline: number | null; question?: PublicQuestion; selected?: string[]
  progress?: PracticeState['progress']; metrics: GuestMetrics
  reveal?: { correct: string[]; explanation?: string; interaction?: Interaction; yourCorrect?: boolean }
}
export type GuestReview = {
  question: PublicQuestion; selected: string[]; correct: string[]; explanation?: string
  interaction?: Interaction; solved?: boolean
}
