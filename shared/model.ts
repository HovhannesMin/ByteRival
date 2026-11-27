import { z } from 'zod'
import type { MonitoringMode } from './integrity'
import { answerShapes, arenaThemeIds, type ArenaTheme } from './arena-style'

export const phases = [
  'LOBBY',
  'QUESTION_INTRO',
  'QUESTION_ACTIVE',
  'QUESTION_CLOSED',
  'ANSWER_REVEAL',
  'ROUND_LEADERBOARD',
  'FINAL_PODIUM',
  'COMPLETED',
  'CANCELLED',
] as const
export type Phase = (typeof phases)[number]
export const types = ['single', 'boolean', 'multiple', 'code', 'poll'] as const
export const codeLanguages = ['JavaScript', 'TypeScript', 'Python', 'HTML', 'CSS', 'SQL', 'Java', 'C', 'C++', 'C#', 'JSON', 'Bash', 'Plain text'] as const
export type CodeLanguage = (typeof codeLanguages)[number]
export const times = [5, 10, 15, 20, 30, 45, 60, 90, 120]
export const pointPresets = [0, 500, 1000, 2000]
export const shapes = answerShapes
export const accents = ['#6d48ec', '#3c71e9', '#c24e92', '#128578', '#aa5720', '#584bd2']
export const artStyles = ['code', 'hack', 'design', 'app', 'graphic', 'ai'] as const
export const identifiers = z.string().regex(/^[a-z0-9-]{1,70}$/i)
export const coverField = z
  .string()
  .regex(/^\/media\/[a-f0-9-]{36}$/)
  .nullable()
  .optional()
export const textField = (max = 120) => z.string().trim().min(1).max(max)
export const shortColor = z.string().regex(/^#[a-f0-9]{6}$/i)
export const preferencesSchema = z.object({
  theme: z.enum(['light', 'dark']).default('light'),
  arenaTheme: z.enum(arenaThemeIds).default('cyberpunk'),
  music: z.number().min(0).max(1).default(0),
  effects: z.number().min(0).max(1).default(0.35),
  reduceMotion: z.boolean().default(false),
})
export type Preferences = z.infer<typeof preferencesSchema>
export const defaultPreferences = preferencesSchema.parse({})
const answer = z.object({
  id: identifiers,
  text: z.string().max(500),
  code: z.string().max(4000).optional(),
  correct: z.boolean(),
  image: coverField,
  imageAlt: z.string().trim().max(300).optional(),
  caption: z.string().trim().max(300).optional(),
})
export const questionSchema = z
  .object({
    id: identifiers,
    text: z.string().max(1500),
    type: z.enum(types),
    seconds: z.number().int().min(3).max(300),
    points: z.number().int().min(0).max(10000),
    mode: z.enum(['speed', 'accuracy']),
    shuffle: z.boolean(),
    explanation: z.string().max(2000).default(''),
    code: z.string().max(6000).default(''),
    language: z.enum(codeLanguages).optional(),
    image: coverField,
    imageAlt: z.string().trim().max(300).optional(),
    caption: z.string().trim().max(300).optional(),
    answers: z.array(answer).min(2).max(6),
  })
  .refine(
    (q) => new Set(q.answers.map((option) => option.id)).size === q.answers.length,
    'Answer IDs must be unique',
  )

export const quizSchema = z.object({
  title: textField(),
  description: z.string().max(2000).default(''),
  course_id: identifiers,
  cover: coverField,
  questions: z
    .array(questionSchema)
    .refine((q) => new Set(q.map((item) => item.id)).size === q.length, 'Question IDs must be unique'),
})
export type Question = z.infer<typeof questionSchema>
export type QuizInput = z.infer<typeof quizSchema>
export type QuizStatus = 'draft' | 'published' | 'archived'
export type Course = {
  id: string
  title: string
  description: string
  color: string
  artwork: string
  cover: string | null
  url: string | null
  archived: number
  groups: number
  students: number
  quizzes: number
}
export type Group = {
  id: string
  course_id: string
  course: string
  name: string
  description: string
  icon: string
  color: string
  start_date: string | null
  timezone: string
  archived: number
  students: number
  completed: number
  accuracy: number
}
export type Student = {
  id: string
  first_name: string
  last_name: string
  display_name: string
  avatar: number
  archived: number
  created: number
  enrolled?: number
  membership_archived?: number
}
export type Assignment = {
  id: string
  group_id: string
  quiz_id: string
  title: string
  name: string
  group: string
  course: string
  created: number
  status: QuizStatus
}
export type Quiz = QuizInput & {
  id: string
  status: QuizStatus
  updated: number
  completed: number
  assignments: Assignment[]
}
export type Ranking = {
  id: string
  name: string
  avatar: number
  rank: number
  score: number
  correct: number
  correctTime: number
  answered: number
  streak: number
  latest: number
  movement: number
  student?: string
}
export type Leader = {
  id: string
  name: string
  avatar: number
  rank: number
  score: number
  correct: number
  correctTime: number
  played: number
  questions: number
  wins: number
  movement: number
}
export type SessionSummary = {
  id: string
  title: string
  group_id: string
  group_name: string
  course: string
  quiz_id: string
  created: number
  phase: Phase
  completed: number | null
  ranked: number
  invalidated: number
  players: number
  accuracy: number
  average: number
}
export type Dashboard = {
  courses: Course[]
  groups: Group[]
  quizzes: Quiz[]
  sessions: SessionSummary[]
  metrics: {
    courses: number
    groups: number
    students: number
    quizzes: number
    completed: number
    accuracy: number
    mostActive?: string
  }
  leaders: Leader[]
  leaderGroup?: { id: string; name: string; course: string }
}
export type Lecturer = {
  id: string
  email: string
  name: string
  demo: boolean
  preferences: Preferences
}
export type Achievement = {
  id: string
  emoji: string
  title: { en: string; hy: string }
  description: { en: string; hy: string }
  metrics: Record<string, number>
}
export type AchievementSnapshot = {
  version: number
  eligible: number
  longestStreak: number
  accuracy: number
  achievements: Achievement[]
}
export type PersonalResult = {
  name: string; avatar: number; rank: number; score: number; correct: number; questions: number
  performance?: AchievementSnapshot
}
export type SessionReport = {
  session: SessionSummary
  rankings: (Ranking & { linkedStudentName: string | null; performance?: AchievementSnapshot })[]
  questions: {
    index: number
    text: string
    code?: string
    language?: CodeLanguage
    image?: string | null
    imageAlt?: string
    caption?: string
    skipped: boolean
    poll?: boolean
    accuracy: number
    options: { id: string; text: string; code?: string; image?: string | null; imageAlt?: string; caption?: string; correct: boolean; count: number }[]
  }[]
  answers: {
    name: string
    question: string
    selected: string[]
    correct: boolean
    skipped: boolean
    points: number
    elapsed: number
  }[]
}
export type StudentProfile = {
  student: Student
  groups: { id: string; name: string; course: string; archived: number; rank?: number; total: number }[]
  history: {
    id: string
    title: string
    group_id: string
    group: string
    completed: number
    score: number
    rank: number
    correct: number
    questions: number
    streak: number
  }[]
}
export type PublicQuestion = Omit<Question, 'answers' | 'explanation'> & {
  answers: (Omit<Question['answers'][number], 'correct'> & { canonicalIndex: number })[]
}
export type GameState = {
  arenaTheme?: ArenaTheme
  pollOnly?: boolean
  monitoring?: MonitoringMode
  id: string
  title: string
  course: string
  group: string
  groupId: string
  assignmentId: string
  pin?: string
  joinOrigin?: string
  ranked: boolean
  locked: boolean
  phase: Phase
  index: number
  total: number
  now: number
  deadline: number | null
  started: number | null
  question?: PublicQuestion
  players: { id: string; name: string; avatar: number; connected: boolean }[]
  submitted: number
  rankings?: Ranking[]
  reveal?: { correct: string[]; explanation: string; counts: Record<string, number>; skipped: boolean }
  me?: {
    id: string
    name: string
    avatar: number
    selected?: string[]
    score: number
    rank?: number
    streak: number
    longestStreak: number
    correct?: boolean
    latest?: number
    member: boolean
  }
}
export const hostActions = [
  'start',
  'next',
  'reveal',
  'skip',
  'cancel',
  'finish',
  'lock',
  'remove',
] as const
export type HostAction = (typeof hostActions)[number]
export const gameIdSchema = z.string().uuid()

export function quizIssue(quiz: Pick<QuizInput, 'questions'>) {
  if (!quiz.questions.length) return 'Add at least one question.'
  for (const [index, q] of quiz.questions.entries()) {
    const count = q.answers.filter((a) => a.correct).length
    const prefix = `Question ${index + 1}`
    if (!q.text.trim()) return `${prefix} needs a prompt.`
    if (q.type === 'code' && !q.code.trim() && !q.answers.some((a) => a.code?.trim()))
      return `${prefix} needs a code snippet.`
    if (q.answers.some((a) => !a.text.trim() && !a.image && !a.code?.trim())) return `${prefix} has an empty answer.`
    if (q.answers.some((a) => a.image && !a.text.trim() && !a.code?.trim() && a.imageAlt === ''))
      return `${prefix} needs a description for its media-only answer.`
    if (q.type === 'poll') continue
    if (q.type === 'boolean' && q.answers.length !== 2) return `${prefix} needs exactly two options.`
    if (q.type === 'multiple' ? count < 2 : count !== 1)
      return `${prefix} needs ${q.type === 'multiple' ? 'at least two correct answers' : 'one correct answer'}.`
  }
}

export function scoreAnswer(question: Question, selected: string[], elapsed: number) {
  const options = new Set(question.answers.map((a) => a.id))
  const chosen = new Set(selected)
  if (
    !selected.length ||
    selected.length !== chosen.size ||
    selected.some((id) => !options.has(id)) ||
    (question.type !== 'multiple' && selected.length !== 1)
  )
    throw new Error('Choose a valid answer.')
  if (question.type === 'poll') return { correct: false, points: 0 }
  const correctOptions = question.answers.filter((a) => a.correct)
  const correct = chosen.size === correctOptions.length && correctOptions.every((a) => chosen.has(a.id))
  const ratio = Math.max(0, Math.min(1, elapsed / (question.seconds * 1000)))
  return {
    correct,
    points: correct
      ? Math.round(question.points * (question.mode === 'accuracy' ? 1 : 1 - 0.5 * ratio))
      : 0,
  }
}

export function compareRank(
  a: { id: string; score: number; correct: number; correctTime: number },
  b: typeof a,
) {
  return (
    b.score - a.score ||
    b.correct - a.correct ||
    a.correctTime - b.correctTime ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}

export function calculateStreak(
  answers: { question_index: number; correct: number }[],
  lastIndex: number,
  skipped: ReadonlySet<number>,
) {
  const correct = new Set(answers.filter((a) => a.correct).map((a) => a.question_index))
  let streak = 0
  for (let index = lastIndex; index >= 0; index--) {
    if (skipped.has(index)) continue
    if (!correct.has(index)) break
    streak++
  }
  return streak
}

export function streakStats(
  answers: { question_index: number; correct: number }[],
  lastIndex: number,
  skipped: ReadonlySet<number>,
) {
  const correct = new Set(answers.filter((answer) => answer.correct).map((answer) => answer.question_index))
  let current = 0, longest = 0
  for (let i = 0; i <= lastIndex; i++) {
    if (skipped.has(i)) continue
    current = correct.has(i) ? current + 1 : 0
    longest = Math.max(longest, current)
  }
  return { current, longest }
}
