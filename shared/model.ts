import { rankingModes, type RankingMode } from './ranking'
import type { PartialCredit, SavedAnswer } from './answer-policy'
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
export const types = ['single', 'boolean', 'multiple', 'code', 'poll', 'puzzle', 'typed', 'match'] as const
export const difficulties = ['unspecified', 'easy', 'medium', 'hard'] as const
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
const item = z.object({ id: identifiers, text: z.string().max(500), image: coverField, imageAlt: z.string().max(300).optional() })
const items = z.array(item).min(2).max(8).refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length)
const sequence = z.array(identifiers).min(2).max(8)
const interaction = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('puzzle'), items, sequences: z.array(sequence).min(1).max(8) }),
  z.object({ kind: z.literal('typed'), accepted: z.array(z.string().max(500)).min(1).max(12),
    caseSensitive: z.boolean().default(true), collapseSpaces: z.boolean().default(false) }),
  z.object({ kind: z.literal('match'), left: items, right: items, pairs: z.array(z.tuple([identifiers, identifiers])).min(2).max(8) }),
])
const matchesIds = (ids: string[], expected: string[]) =>
  ids.length === expected.length && new Set(ids).size === ids.length && ids.every((id) => expected.includes(id))
export type Interaction = z.infer<typeof interaction>
export type PublicInteraction =
  | { kind: 'puzzle'; items: z.infer<typeof items> }
  | { kind: 'typed' }
  | { kind: 'match'; left: z.infer<typeof items>; right: z.infer<typeof items> }
export const isInteractive = (type: string) => type === 'puzzle' || type === 'typed' || type === 'match'
export const bankMetadata = z.object({
  topic: z.string().trim().max(100).optional(),
  subtopic: z.string().trim().max(100).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  difficulty: z.enum(difficulties).optional(),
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
    answers: z.array(answer).max(6),
    interaction: interaction.optional(),
    source: z.object({ id: identifiers, revision: z.number().int().positive() }).optional(),
  })
  .extend(bankMetadata.shape)
  .refine(
    (q) => new Set(q.answers.map((option) => option.id)).size === q.answers.length,
    'Answer IDs must be unique',
  )
  .refine((q) => isInteractive(q.type) ? q.interaction?.kind === q.type && q.answers.length === 0
    : !q.interaction && q.answers.length >= 2, 'Question configuration does not match its type.')
  .refine(({ interaction: value }) => {
    if (!value || value.kind === 'typed') return true
    if (value.kind === 'puzzle') return value.sequences.every((order) => matchesIds(order, value.items.map((i) => i.id)))
    return matchesIds(value.pairs.map(([left]) => left), value.left.map((i) => i.id)) &&
      matchesIds(value.pairs.map(([, right]) => right), value.right.map((i) => i.id)) &&
      !value.left.some((left) => value.right.some((right) => right.id === left.id))
  }, 'Provide a complete sequence or one-to-one mapping with unique item IDs.')

export const quizSchema = z.object({
  rankingMode: z.enum(rankingModes).optional(),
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
  publication?: import('./publication').PublicationInfo
  rankingMode: RankingMode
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
  questions: number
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
  rankingMode: RankingMode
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
  platformAdmin?: boolean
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
  rankingMode: RankingMode
  name: string; avatar: number; rank: number; score: number; correct: number; questions: number
  performance?: AchievementSnapshot
}
export type SessionReport = {
  retainedAnswers: boolean
  session: SessionSummary
  rankings: (Ranking & { linkedStudentName: string | null; guestWorkspace: number; performance?: AchievementSnapshot })[]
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
    interaction?: Interaction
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
    rankingMode: RankingMode
    streak: number
  }[]
}
export type PublicQuestion = Omit<Question, 'answers' | 'explanation' | 'interaction' | 'source' | 'topic' | 'subtopic' | 'tags' | 'difficulty'> & {
  answers: (Omit<Question['answers'][number], 'correct'> & { canonicalIndex: number })[]
  interaction?: PublicInteraction
}
export type GameState = {
  rankingMode: RankingMode
  gameMode?: 'classic' | 'lightning' | 'level' | 'neural'
  levelProgress?: { difficulty: string; total: number; completed: number; current: boolean }[]
  arenaTheme?: ArenaTheme
  pollOnly?: boolean
  monitoring?: MonitoringMode
  fullscreenMonitoring?: boolean
  id: string
  title: string
  course: string
  group: string
  groupId: string
  assignmentId: string
  pin?: string
  joinOrigin?: string
  guestAccess?: boolean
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
  answerPolicy?: 1 | 2
  integrityPolicy?: 1 | 2
  saved?: number
  pausedAt?: number
  rankings?: Ranking[]
  reveal?: { correct: string[]; explanation: string; counts: Record<string, number>; skipped: boolean; interaction?: Interaction }
  me?: {
    id: string
    name: string
    avatar: number
    selected?: string[]
    draft?: SavedAnswer
    partial?: PartialCredit
    score: number
    rank?: number
    correctCount?: number
    questions?: number
    streak: number
    longestStreak: number
    neuralNodes?: number[]
    correct?: boolean
    latest?: number
    member: boolean
  }
}
export const hostActions = [
  'start',
  'next',
  'reveal',
  'pause',
  'resume',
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
    if (q.interaction) {
      const value = q.interaction
      if (value.kind === 'typed' && value.accepted.some((answer) => !answer.trim())) return `${prefix} has an empty accepted answer.`
      if (value.kind === 'puzzle' && value.items.some((i) => !i.text.trim())) return `${prefix} has an empty puzzle item.`
      if (value.kind === 'match' && [...value.left, ...value.right].some((i) => !i.text.trim() && !(i.image && i.imageAlt?.trim())))
        return `${prefix} has an empty match item or missing image description.`
      continue
    }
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

export function normalizeTypedAnswer(answer: string, rule: { caseSensitive: boolean; collapseSpaces: boolean }) {
  const trimmed = answer.normalize('NFC').trim()
  const spaces = rule.collapseSpaces ? trimmed.replace(/\s+/gu, ' ') : trimmed
  return rule.caseSensitive ? spaces : spaces.toLowerCase()
}

export function multipleCredit(question: Question, selected: string[]) {
  const options = new Set(selected)
  const correct = question.answers.filter((answer) => answer.correct)
  const wrong = question.answers.length - correct.length
  const selectedCorrect = correct.filter((answer) => options.has(answer.id)).length
  const selectedWrong = options.size - selectedCorrect
  const fraction = correct.length
    ? Math.max(0, Math.min(1, selectedCorrect / correct.length - (wrong ? selectedWrong / wrong : 0))) : 0
  return { fraction, selectedCorrect, totalCorrect: correct.length }
}

export function scoreAnswer(question: Question, selected: string[], elapsed: number, partial = false) {
  const value = question.interaction
  if (value) {
    let correct: boolean
    if (value.kind === 'typed') {
      if (selected.length !== 1 || !selected[0].trim() || selected[0].length > 500) throw new Error('Enter an answer of up to 500 characters.')
      correct = value.accepted.some((answer) => normalizeTypedAnswer(answer, value) === normalizeTypedAnswer(selected[0], value))
    } else if (value.kind === 'puzzle') {
      if (!matchesIds(selected, value.items.map((item) => item.id))) throw new Error('Arrange each puzzle item once.')
      correct = value.sequences.some((order) => order.every((id, i) => id === selected[i]))
    } else {
      const pairs = selected.map((pair) => pair.split(':'))
      if (pairs.some((pair) => pair.length !== 2) ||
        !matchesIds(pairs.map(([left]) => left), value.left.map((item) => item.id)) ||
        !matchesIds(pairs.map(([, right]) => right), value.right.map((item) => item.id))) throw new Error('Match every item to a different partner.')
      correct = value.pairs.every(([left, right]) => selected.includes(left + ':' + right))
    }
    return { correct, points: scorePoints(question, correct, elapsed) }
  }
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
  return {
    correct,
    points: partial && question.type === 'multiple'
      ? Math.round(fullPoints(question, elapsed) * multipleCredit(question, selected).fraction)
      : scorePoints(question, correct, elapsed),
  }
}

function fullPoints(question: Question, elapsed: number) {
  const ratio = Math.max(0, Math.min(1, elapsed / (question.seconds * 1000)))
  return question.points * (question.mode === 'accuracy' ? 1 : 1 - 0.5 * ratio)
}
function scorePoints(question: Question, correct: boolean, elapsed: number) {
  return correct ? Math.round(fullPoints(question, elapsed)) : 0
}

export function questionAssets(q: Question) {
  const match = q.interaction?.kind === 'match' ? [...q.interaction.left, ...q.interaction.right] : []
  return [q.image, ...q.answers.map((answer) => answer.image), ...match.map((item) => item.image)]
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
