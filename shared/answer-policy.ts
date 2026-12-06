import { z } from 'zod'
import { identifiers } from './model'

export const answerInput = z.strictObject({
  question: identifiers,
  selected: z.array(z.string().max(500)).max(8),
  round: z.number().int().min(0).max(1000).optional(),
  revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER - 1).optional(),
  retry: z.boolean().optional(),
})
export type AnswerInput = z.infer<typeof answerInput>
export type DraftUpdate = Pick<AnswerInput, 'round' | 'revision'>
export type SavedAnswer = { selected: string[]; revision: number }
export type AnswerReceipt = SavedAnswer & { stale?: boolean }
export type PartialCredit = { selectedCorrect: number; totalCorrect: number; points: number }
