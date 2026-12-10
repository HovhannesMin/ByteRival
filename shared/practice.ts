import type { Interaction, Leader, PublicQuestion, StudentProfile } from './model'
import type { PartialCredit, SavedAnswer } from './answer-policy'

export const practiceModes = ['classic', 'lightning', 'level', 'neural'] as const
export type PracticeMode = typeof practiceModes[number]
export type PracticeKind = 'solo' | 'private'
export const lightningTimes = [5, 8, 10, 15] as const
export type StudentIdentity = {
  id: string
  name: string
  avatar: number
  email: string
  reduceMotion: boolean
  independent?: boolean
}
export type StudentGroup = { id: string; name: string; course: string; timezone: string }
export type PracticeQuiz = {
  id: string; groupId: string; group: string; course: string; title: string
  questions: number; seconds: number; topics: string[]; solo: boolean; multiplayer: boolean
  modes: Record<PracticeMode, string | null>
}
export type PracticeStanding = {
  id: string; name: string; avatar: number; rank: number; score: number; correct: number
  questions: number; streak: number; currentStreak: number; nodes: number[]; you: boolean
  stages: { difficulty: string; total: number; correct: number }[]
}
export type PracticeState = {
  id: string; title: string; mode: PracticeMode; kind: PracticeKind; group: string; quizId: string; groupId: string
  joinOrigin?: string; pin: string | null; phase: 'lobby' | 'question' | 'reveal' | 'completed' | 'cancelled'
  index: number; total: number; serverTime: number; deadline: number | null; host: boolean
  players: { id: string; name: string; avatar: number }[]
  question?: PublicQuestion; difficulty?: string; selected?: string[]
  answerPolicy?: 1 | 2; draft?: SavedAnswer
  progress?: { difficulty: string; total: number; completed: number; current: boolean }[]
  reveal?: { correct: string[]; explanation?: string; interaction?: Interaction; yourCorrect?: boolean; partial?: PartialCredit }
  standings?: PracticeStanding[]; me?: PracticeStanding; rematch: string | null; canReview: boolean; canRetry: boolean
}
export type PracticeHistory = {
  id: string; title: string; group: string; mode: PracticeMode; kind: PracticeKind
  completed: number; score: number; correct: number; questions: number; rank: number
}
export type StudentHome = {
  groups: (StudentGroup & { total: number; monthly: number; rank: number | null })[]
  history: StudentProfile['history']; practice: PracticeHistory[]; practiceCount: number
  officialCount: number; correct: number; questions: number; streak: number
  achievements: { id: string; title: string; awarded: string[] }[]
}
export type StudentBoard = { rows: (Leader & { you: boolean })[]; zone: string; month: string }
